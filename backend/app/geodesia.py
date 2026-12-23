"""Geometría pura sobre la esfera terrestre. No depende de la base ni de FastAPI."""
import math

Punto = tuple[float, float]


def haversine_km(a: Punto, b: Punto) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (*a, *b))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    return 2 * 6371.0088 * math.asin(math.sqrt(min(1.0, h)))
