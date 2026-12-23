"""Hoja de ruta semanal en Excel para trabajo en campo (RF-010)."""
import io

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.worksheet import Worksheet

from ..models import HojaRutaSemanal

_AZUL, _GRIS = "1B365D", "F1F5F9"
_BORDE = Border(*(Side(style="thin", color="CBD5E1") for _ in range(4)))
_COLUMNAS = [
    ("N.º", 6), ("Barrio", 24), ("Parroquia", 18), ("Cantón", 14), ("Tipo de gestión", 16), ("Estado", 13),
    ("Hora check-in", 16), ("Prospectos", 11), ("Observaciones", 34), ("Firma del socio / responsable", 30),
]
_GESTION = {"PROSPECCION": "Prospección", "COBRANZA": "Cobranza", "NOVACION": "Novación", "BRIGADA": "Brigada comercial"}
_ESTADO = {"PENDIENTE": "Pendiente", "EN_SITIO": "En sitio", "VISITADO": "Visitado", "REPROGRAMADO": "Reprogramado"}


def _escribir(hoja: Worksheet, fila: int, columna: int, valor, **estilo):
    celda = hoja.cell(fila, columna, valor)
    if isinstance(valor, str):
        celda.data_type = "s"  # un texto que empiece con «=» no debe convertirse en fórmula
    for atributo, dato in estilo.items():
        setattr(celda, atributo, dato)
    return celda


def ruta_a_xlsx(ruta: HojaRutaSemanal) -> bytes:
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Hoja de ruta"
    total = len(_COLUMNAS)
    relleno, centrado = PatternFill("solid", fgColor=_AZUL), Alignment(horizontal="center", vertical="center")

    encabezados = [
        ("Cooperativa de Ahorro y Crédito Padre Julián Lorente", 16, 28),
        (f"Hoja de Ruta Semanal · {ruta.codigo_ruta}", 12, 20),
    ]
    for fila, (texto, tamano, alto) in enumerate(encabezados, start=1):
        hoja.merge_cells(start_row=fila, end_row=fila, start_column=1, end_column=total)
        _escribir(hoja, fila, 1, texto, font=Font(bold=True, size=tamano, color="FFFFFF"), fill=relleno, alignment=centrado)
        hoja.row_dimensions[fila].height = alto

    datos = [
        ("Oficial de crédito", ruta.oficial_credito, "Agencia", ruta.agencia.nombre_agencia),
        ("Semana", f"{ruta.semana_numero} (del {ruta.fecha_inicio:%d/%m/%Y} al {ruta.fecha_fin:%d/%m/%Y})",
         "Estado", ruta.estado.replace("_", " ").capitalize()),
        ("Distancia en línea recta", f"{ruta.distancia_total_km:.2f} km", "Cartera objetivo", ruta.cartera_objetivo),
        ("Indicaciones", ruta.observaciones or "—", None, None),
    ]
    for fila, (etiqueta1, valor1, etiqueta2, valor2) in enumerate(datos, start=4):
        hoja.merge_cells(start_row=fila, end_row=fila, start_column=1, end_column=2)
        _escribir(hoja, fila, 1, etiqueta1, font=Font(bold=True, color=_AZUL))
        hoja.merge_cells(start_row=fila, end_row=fila, start_column=3, end_column=6 if etiqueta2 else total)
        _escribir(hoja, fila, 3, valor1, alignment=Alignment(wrap_text=True, vertical="top"))
        if etiqueta2:
            hoja.merge_cells(start_row=fila, end_row=fila, start_column=7, end_column=8)
            _escribir(hoja, fila, 7, etiqueta2, font=Font(bold=True, color=_AZUL))
            _escribir(hoja, fila, 9, valor2, number_format='"$"#,##0.00', alignment=Alignment(horizontal="left"))

    fila_tabla = 9
    for columna, (titulo, ancho) in enumerate(_COLUMNAS, start=1):
        _escribir(hoja, fila_tabla, columna, titulo, font=Font(bold=True, color="FFFFFF"), fill=relleno, border=_BORDE,
                  alignment=Alignment(horizontal="center", vertical="center", wrap_text=True))
        hoja.column_dimensions[hoja.cell(fila_tabla, columna).column_letter].width = ancho
    hoja.row_dimensions[fila_tabla].height = 30

    for i, visita in enumerate(ruta.visitas):
        fila, barrio = fila_tabla + 1 + i, visita.barrio
        valores = [
            visita.orden_secuencial, barrio.nombre_barrio, barrio.parroquia, barrio.canton,
            _GESTION[visita.tipo_gestion], _ESTADO[visita.estado_visita],
            visita.hora_checkin.strftime("%d/%m/%Y %H:%M") if visita.hora_checkin else "",
            visita.prospectos_captados if visita.hora_checkin else "", visita.observaciones_campo, "",
        ]
        for columna, valor in enumerate(valores, start=1):
            alineado = Alignment(horizontal="center" if columna in (1, 6, 7, 8) else "left", vertical="center", wrap_text=True)
            celda = _escribir(hoja, fila, columna, valor, border=_BORDE, alignment=alineado)
            if i % 2:
                celda.fill = PatternFill("solid", fgColor=_GRIS)
        hoja.row_dimensions[fila].height = 36

    fila_firma = fila_tabla + len(ruta.visitas) + 4
    for inicio, fin, texto in ((2, 4, "Firma del Oficial de Crédito"), (7, 9, "Firma del Jefe de Agencia")):
        hoja.merge_cells(start_row=fila_firma, end_row=fila_firma, start_column=inicio, end_column=fin)
        _escribir(hoja, fila_firma, inicio, texto, font=Font(color=_AZUL), alignment=Alignment(horizontal="center"))
        for columna in range(inicio, fin + 1):
            hoja.cell(fila_firma, columna).border = Border(top=Side(style="medium", color=_AZUL))

    hoja.sheet_view.showGridLines = False
    hoja.freeze_panes = hoja.cell(fila_tabla + 1, 1)
    hoja.page_setup.orientation, hoja.page_setup.paperSize = "landscape", hoja.PAPERSIZE_A4
    hoja.page_setup.fitToWidth, hoja.page_setup.fitToHeight = 1, 0
    hoja.sheet_properties.pageSetUpPr.fitToPage = True
    hoja.print_title_rows = f"{fila_tabla}:{fila_tabla}"
    salida = io.BytesIO()
    libro.save(salida)
    return salida.getvalue()
