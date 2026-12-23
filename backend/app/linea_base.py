"""Línea base cuantitativa REAL de la COAC (Documento de Visión, Anexo 3.A).

Única fuente de cifras institucionales. Los totales de zona son los publicados en el
documento: no equivalen a la suma de las 11 agencias (la Zona 1 acumula oficinas que el
documento no desglosa) ni las 4 zonas suman el consolidado institucional.
"""

INSTITUCIONAL = {"barrios": 1852, "cartera": 43_998_961.0, "creditos": 18_813}

POR_ZONA = {
    "Z1": {"barrios": 156, "cartera": 12_038_283.0, "creditos": 4_906},
    "Z2": {"barrios": 475, "cartera": 11_613_055.0, "creditos": 5_341},
    "Z3": {"barrios": 386, "cartera": 8_104_127.0, "creditos": 4_068},
    "Z4": {"barrios": 311, "cartera": 3_724_409.0, "creditos": 1_614},
}

POR_AGENCIA = {
    "Oficina Norte": {"barrios": 80, "cartera": 4_208_662.0, "creditos": 1_585},
    "Cariamanga": {"barrios": 158, "cartera": 2_820_631.0, "creditos": 1_451},
    "Catacocha": {"barrios": 131, "cartera": 2_331_013.0, "creditos": 1_182},
    "Catamayo": {"barrios": 121, "cartera": 5_999_398.0, "creditos": 2_477},
    "Celica": {"barrios": 65, "cartera": 462_014.0, "creditos": 231},
    "Malacatos": {"barrios": 96, "cartera": 3_086_985.0, "creditos": 1_624},
    "Palanda": {"barrios": 144, "cartera": 1_709_853.0, "creditos": 732},
    "Vilcabamba": {"barrios": 67, "cartera": 1_716_511.0, "creditos": 991},
    "Zumba": {"barrios": 79, "cartera": 1_590_779.0, "creditos": 721},
    "Pasaje": {"barrios": 131, "cartera": 1_056_451.0, "creditos": 580},
    "Piñas": {"barrios": 180, "cartera": 2_667_958.0, "creditos": 1_034},
}


def con_promedios(base: dict, alcance: str) -> dict:
    return {
        "alcance": alcance,
        **base,
        "creditos_por_barrio": round(base["creditos"] / base["barrios"], 1),
        "cartera_por_barrio": round(base["cartera"] / base["barrios"]),
    }
