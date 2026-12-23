"""Datos de demostración. Qué es real y qué es sintético:

- REAL: zonas, agencias, cartera/créditos promedio por agencia (linea_base.py) y coordenadas
  (OpenStreetMap). Oficina Norte, Catamayo y Cariamanga usan la sucursal mapeada en OSM; el
  resto, el centro de su cabecera. `El Rosal` y `Clodoveo` no están en OSM: son aproximadas.
- SINTÉTICO: reparto de la cartera entre barrios, morosidad, densidad, familias, socios,
  metas, prospectos y oficiales. Las cédulas empiezan en 99 (provincia inexistente).
"""

ZONAS = [
    ("Z1", "Zona 1 - Norte", "Oficina Norte y sector urbano de la ciudad de Loja"),
    ("Z2", "Zona 2 - R5", "Cariamanga, Catacocha, Catamayo y Celica"),
    ("Z3", "Zona 3 - R5", "Malacatos, Palanda, Vilcabamba y Zumba"),
    ("Z4", "Zona 4 - R5", "Pasaje y Piñas, provincia de El Oro"),
]


def _agencia(zona, nombre, canton, provincia, direccion, lat, lng, meta):
    return dict(zona=zona, nombre=nombre, canton=canton, provincia=provincia, direccion=direccion, lat=lat, lng=lng, meta=meta)


AGENCIAS = [
    _agencia("Z1", "Oficina Norte", "Loja", "Loja", "Sector norte de la ciudad de Loja", -3.98805, -79.20447, 185000),
    _agencia("Z2", "Catamayo", "Catamayo", "Loja", "Av. Catamayo, La Florida", -3.98675, -79.35701, 240000),
    _agencia("Z2", "Cariamanga", "Calvas", "Loja", "Daniel Ojeda, sector San Vicente", -4.32636, -79.55563, 120000),
    _agencia("Z2", "Catacocha", "Paltas", "Loja", "Centro de Catacocha", -4.05031, -79.64976, 98000),
    _agencia("Z2", "Celica", "Celica", "Loja", "Centro de Celica", -4.10304, -79.95593, 32000),
    _agencia("Z3", "Malacatos", "Loja", "Loja", "Parque Central de Malacatos", -4.21936, -79.25860, 130000),
    _agencia("Z3", "Palanda", "Palanda", "Zamora Chinchipe", "Parque Central de Palanda", -4.64865, -79.13290, 75000),
    _agencia("Z3", "Vilcabamba", "Loja", "Loja", "Centro de Vilcabamba", -4.26074, -79.22262, 78000),
    _agencia("Z3", "Zumba", "Chinchipe", "Zamora Chinchipe", "Parque Central de Zumba", -4.86339, -79.13081, 70000),
    _agencia("Z4", "Pasaje", "Pasaje", "El Oro", "Centro de Pasaje", -3.32783, -79.80783, 60000),
    _agencia("Z4", "Piñas", "Piñas", "El Oro", "Centro de Piñas", -3.68052, -79.68252, 115000),
]

_CODIGO_CANTON = {
    "Loja": "1101", "Calvas": "1102", "Catamayo": "1103", "Celica": "1104", "Paltas": "1109",
    "Chinchipe": "1902", "Palanda": "1908", "Pasaje": "0709", "Piñas": "0710",
}

# agencia, barrio, parroquia, lat, lng, radio_m, hab/km², familias, peso cartera, peso créditos, mora %, socios, potenciales
_BARRIOS = [
    ("Oficina Norte", "San Sebastián", "San Sebastián", -4.00158, -79.20127, 420, 7800, 640, 1.70, 1.60, 2.4, 92, 46),
    ("Oficina Norte", "La Pradera", "San Sebastián", -4.01323, -79.19750, 450, 6100, 720, 1.45, 1.35, 3.1, 78, 41),
    ("Oficina Norte", "El Rosal", "San Sebastián", -4.02450, -79.20100, 400, 4300, 510, 0.55, 0.50, 3.9, 16, 38),
    ("Oficina Norte", "El Capulí", "Punzara", -4.04866, -79.19623, 500, 1500, 260, 0.35, 0.40, 5.2, 9, 29),
    ("Oficina Norte", "La Argelia", "Punzara", -4.04028, -79.20225, 550, 2900, 480, 0.80, 0.75, 4.1, 21, 44),
    ("Oficina Norte", "El Valle", "El Valle", -3.98017, -79.20143, 480, 5600, 690, 1.65, 1.70, 2.8, 88, 39),
    ("Oficina Norte", "Punzara", "Punzara", -4.02648, -79.21392, 520, 3400, 560, 0.60, 0.70, 8.7, 24, 27),
    ("Oficina Norte", "Jipiro", "El Valle", -3.97164, -79.20398, 450, 3900, 430, 1.10, 1.00, 2.2, 47, 33),
    ("Oficina Norte", "Clodoveo", "Sucre", -3.97950, -79.21550, 430, 6900, 610, 0.95, 1.10, 7.4, 66, 22),
    ("Oficina Norte", "Los Molinos", "San Sebastián", -4.00877, -79.20329, 350, 5200, 380, 1.25, 1.15, 6.8, 58, 12),
    ("Oficina Norte", "Zamora Huayco", "San Sebastián", -4.00666, -79.18692, 480, 3100, 450, 1.00, 0.95, 1.9, 23, 36),
    ("Oficina Norte", "Pedestal", "Sucre", -3.99530, -79.20785, 380, 6400, 520, 0.60, 0.80, 9.6, 19, 14),
    ("Catamayo", "San José", "San José", -3.99740, -79.35243, 450, 4100, 540, 1.50, 1.45, 2.9, 81, 42),
    ("Catamayo", "Trapichillo", "Catamayo", -3.97021, -79.36762, 600, 1900, 330, 0.70, 0.70, 4.4, 14, 34),
    ("Catamayo", "La Vega", "Catamayo", -4.00565, -79.38291, 700, 420, 95, 0.80, 0.85, 7.1, 29, 9),
    ("Cariamanga", "San Sebastián", "Cariamanga", -4.32878, -79.55267, 400, 3300, 310, 1.30, 1.30, 3.3, 46, 31),
    ("Cariamanga", "San Vicente", "San Vicente", -4.32416, -79.55135, 420, 2800, 390, 1.00, 0.95, 4.0, 15, 33),
    ("Cariamanga", "Chile", "Chile", -4.32989, -79.56108, 450, 1700, 240, 0.70, 0.75, 8.2, 20, 11),
    ("Catacocha", "El Purón", "Catacocha", -4.03196, -79.66249, 550, 380, 85, 1.35, 1.30, 5.4, 22, 10),
    ("Catacocha", "San Vicente del Río", "San Antonio", -4.08227, -79.58166, 800, 45, 170, 0.65, 0.70, 11.8, 6, 2),
    ("Celica", "San Vicente", "Celica", -4.09836, -79.95832, 400, 1400, 190, 1.30, 1.25, 4.8, 7, 24),
    ("Celica", "Defensa Civil", "Celica", -4.10219, -79.95262, 380, 950, 150, 0.70, 0.75, 9.1, 4, 6),
    ("Malacatos", "Taxiche", "Malacatos", -4.21840, -79.24246, 600, 620, 140, 1.40, 1.35, 2.1, 33, 28),
    ("Malacatos", "El Carmen", "Malacatos", -4.20095, -79.22858, 650, 340, 260, 0.95, 0.95, 3.0, 19, 30),
    ("Malacatos", "Landangui", "Malacatos", -4.20540, -79.22505, 700, 310, 90, 0.65, 0.70, 6.9, 21, 8),
    ("Palanda", "Santa Ana", "Palanda", -4.61541, -79.12607, 900, 60, 140, 0.70, 0.75, 10.4, 5, 3),
    ("Palanda", "Valladolid", "Valladolid", -4.55126, -79.13230, 850, 280, 130, 1.30, 1.25, 4.6, 17, 13),
    ("Vilcabamba", "Yamburara Bajo", "Vilcabamba", -4.26043, -79.21549, 600, 740, 160, 1.25, 1.20, 1.8, 37, 26),
    ("Vilcabamba", "Cucanamá Alto", "Vilcabamba", -4.25149, -79.24118, 750, 130, 85, 0.75, 0.80, 7.8, 14, 5),
    ("Zumba", "El Tablón", "Zumba", -4.89469, -79.11116, 900, 55, 190, 0.80, 0.80, 9.9, 8, 4),
    ("Zumba", "El Progreso", "Zumba", -4.81297, -79.11000, 900, 90, 52, 1.20, 1.20, 5.0, 13, 11),
    ("Pasaje", "Loma de Franco", "Loma de Franco", -3.34320, -79.79218, 500, 4600, 580, 1.25, 1.25, 4.9, 12, 40),
    ("Pasaje", "Tres Cerritos", "Pasaje", -3.32715, -79.76560, 800, 210, 70, 0.75, 0.75, 8.8, 3, 7),
    ("Piñas", "San Jacinto", "Piñas", -3.67279, -79.67585, 450, 2300, 290, 1.25, 1.20, 3.2, 30, 32),
    ("Piñas", "Piñas Grande", "Piñas Grande", -3.66791, -79.69646, 550, 1600, 250, 1.00, 1.00, 3.8, 9, 27),
    ("Piñas", "Loma Larga", "Piñas", -3.71279, -79.68956, 800, 120, 45, 0.75, 0.80, 7.3, 8, 5),
]

_POR_AGENCIA = {a["nombre"]: a for a in AGENCIAS}
BARRIOS = [
    dict(
        agencia=ag, nombre=nombre, parroquia=parroquia, lat=lat, lng=lng, radio=radio, densidad=densidad,
        familias=familias, peso_cartera=pc, peso_creditos=pn, mora=mora, socios=socios, potenciales=potenciales,
        canton=_POR_AGENCIA[ag]["canton"], provincia=_POR_AGENCIA[ag]["provincia"],
        # Código interno de microzona: cantón INEC + secuencial (no es un código censal oficial).
        codigo=f"{_CODIGO_CANTON[_POR_AGENCIA[ag]['canton']]}-B{i:03d}",
    )
    for i, (ag, nombre, parroquia, lat, lng, radio, densidad, familias, pc, pn, mora, socios, potenciales)
    in enumerate(_BARRIOS, start=1)
]

# visitadas = paradas ya cumplidas al sembrar; los 3 primeros oficiales están en campo.
RUTAS = [
    dict(agencia="Oficina Norte", oficial="Diego Armijos", estado="EN_CURSO", visitadas=1, bateria=87,
         observaciones="Recorrido sur de la ciudad de Loja definido en el Documento de Visión",
         paradas=[("San Sebastián", "NOVACION"), ("La Pradera", "NOVACION"), ("El Rosal", "BRIGADA"),
                  ("El Capulí", "PROSPECCION"), ("La Argelia", "BRIGADA")]),
    dict(agencia="Catamayo", oficial="María Fernanda Jaramillo", estado="EN_CURSO", visitadas=1, bateria=64,
         observaciones="Novaciones en San José y brigada en Trapichillo",
         paradas=[("San José", "NOVACION"), ("Trapichillo", "BRIGADA"), ("La Vega", "COBRANZA")]),
    dict(agencia="Malacatos", oficial="Andrés Villavicencio", estado="EN_CURSO", visitadas=1, bateria=73,
         observaciones="Fincas agropecuarias del valle de Malacatos",
         paradas=[("Taxiche", "NOVACION"), ("El Carmen", "NOVACION"), ("Landangui", "COBRANZA")]),
    dict(agencia="Cariamanga", oficial="Lucía Cueva", estado="PLANIFICADA", visitadas=0, bateria=100,
         observaciones="Pendiente de validación por Jefatura de Agencia",
         paradas=[("San Vicente", "BRIGADA"), ("San Sebastián", "NOVACION"), ("Chile", "COBRANZA")]),
]

# Rutas ya cerradas, para que el reporte de supervisión pueda medir cumplimiento e impacto.
# semanas = antigüedad; omitidas = barrios que el oficial no visitó.
RUTAS_HISTORICAS = [
    dict(agencia="Oficina Norte", oficial="Diego Armijos", semanas=7, omitidas=[],
         paradas=["El Valle", "Jipiro", "Clodoveo", "Pedestal"]),
    dict(agencia="Oficina Norte", oficial="Diego Armijos", semanas=5, omitidas=[],
         paradas=["San Sebastián", "Los Molinos", "Zamora Huayco", "La Pradera", "Punzara"]),
    dict(agencia="Catamayo", oficial="María Fernanda Jaramillo", semanas=6, omitidas=["La Vega"],
         paradas=["San José", "Trapichillo", "La Vega"]),
    dict(agencia="Catamayo", oficial="María Fernanda Jaramillo", semanas=5, omitidas=[],
         paradas=["San José", "Trapichillo"]),
    dict(agencia="Malacatos", oficial="Andrés Villavicencio", semanas=6, omitidas=[],
         paradas=["Taxiche", "El Carmen", "Landangui"]),
    dict(agencia="Cariamanga", oficial="Lucía Cueva", semanas=5, omitidas=["San Vicente", "Chile"],
         paradas=["San Sebastián", "San Vicente", "Chile"]),
]

# Cuentas de demostración; su contraseña es config.CLAVE_DEMO.
USUARIOS = [
    dict(username="admin.bi", nombre="Valeria Torres", cargo="Analista Senior de Inteligencia de Negocios",
         rol="ADMIN_BI", agencia=None),
    dict(username="jefe.norte", nombre="Carlos Mendoza", cargo="Jefe de Agencia", rol="JEFE_AGENCIA",
         agencia="Oficina Norte"),
    dict(username="oficial.loja", nombre="Diego Armijos", cargo="Oficial de Crédito", rol="OFICIAL_CREDITO",
         agencia="Oficina Norte"),
    dict(username="supervisor.met", nombre="Lucía Ordóñez", cargo="Jefatura de Metodología",
         rol="SUPERVISOR_METODOLOGICO", agencia=None),
]

# (nombre ficticio, negocio, actividad): 42 prospectos, uno por barrio y 6 adicionales en Loja.
PROSPECTOS = [
    ("Rosa Elena Guamán", "Panadería San Sebastián", "MICROEMPRESA"), ("Luis Alberto Torres", "Ferretería La Pradera", "COMERCIO"),
    ("Carmen Pineda", "Bazar y Papelería El Rosal", "COMERCIO"), ("José Vicente Macas", "Vivero El Capulí", "AGROPECUARIO"),
    ("Ana Lucía Sarango", "Copias y Café Universitario", "SERVICIOS"), ("Manuel Quizhpe", "Mecánica El Valle", "SERVICIOS"),
    ("Gloria Cartuche", "Tienda Doña Gloria", "COMERCIO"), ("Patricio Ríos", "Deportes Jipiro", "COMERCIO"),
    ("Narcisa Poma", "Confecciones Narcisa", "MICROEMPRESA"), ("Ángel Medina", "Carpintería Los Molinos", "MICROEMPRESA"),
    ("Verónica Salinas", "Lácteos Zamora Huayco", "MICROEMPRESA"), ("Segundo Chalán", "Artesanías El Mirador", "MICROEMPRESA"),
    ("Martha Ludeña", "Comedor San José", "SERVICIOS"), ("Jorge Celi", "Cañaveral Trapichillo", "AGROPECUARIO"),
    ("Bolívar Encalada", "Finca La Vega", "AGROPECUARIO"), ("Teresa Cueva", "Café Molido Calvas", "MICROEMPRESA"),
    ("Hugo Jumbo", "Agroinsumos San Vicente", "COMERCIO"), ("Elsa Rogel", "Peluquería Elsa", "SERVICIOS"),
    ("Wilson Yaguana", "Granja Avícola El Purón", "AGROPECUARIO"), ("Dolores Agila", "Maní y Granos del Río", "AGROPECUARIO"),
    ("Franklin Guaycha", "Tercena San Vicente", "COMERCIO"), ("Nelly Balcázar", "Costuras Nelly", "MICROEMPRESA"),
    ("Ramiro Tapia", "Panela Orgánica Taxiche", "AGROPECUARIO"), ("Blanca Abad", "Hortalizas El Carmen", "AGROPECUARIO"),
    ("Óscar Valdivieso", "Hostería Landangui", "SERVICIOS"), ("Miguel Jiménez", "Ganadería Santa Ana", "AGROPECUARIO"),
    ("Sonia Alverca", "Café de Altura Valladolid", "AGROPECUARIO"), ("Esteban Toledo", "Cabañas Yamburara", "SERVICIOS"),
    ("Julia Ochoa", "Miel Cucanamá", "AGROPECUARIO"), ("Darwin Flores", "Finca Cafetera El Tablón", "AGROPECUARIO"),
    ("Magaly Neira", "Abarrotes El Progreso", "COMERCIO"), ("Kléver Romero", "Distribuidora Loma de Franco", "COMERCIO"),
    ("Digna Espinoza", "Banano Tres Cerritos", "AGROPECUARIO"), ("Fabián Loayza", "Taller San Jacinto", "SERVICIOS"),
    ("Yolanda Gallardo", "Dulces Piñas Grande", "MICROEMPRESA"), ("Iván Aguilar", "Orquídeas Loma Larga", "AGROPECUARIO"),
    ("Paola Benítez", "Farmacia San Sebastián", "COMERCIO"), ("Édison Granda", "Cerrajería La Pradera", "SERVICIOS"),
    ("Mónica Erazo", "Repostería El Rosal", "MICROEMPRESA"), ("Freddy Lima", "Huevos El Capulí", "AGROPECUARIO"),
    ("Diana Correa", "Internet La Argelia", "SERVICIOS"), ("Raúl Montaño", "Víveres El Valle", "COMERCIO"),
]
