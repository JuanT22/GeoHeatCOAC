"""Regenera app/data/trazados.json con geometría vial real (OSRM / OpenStreetMap).

Solo hace falta ejecutarlo si cambian las paradas de las rutas semilla; la aplicación
usa el JSON ya generado y no necesita internet:
    python scripts/generar_trazados.py
"""
import json
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.datos_semilla import AGENCIAS, BARRIOS, RUTAS  # noqa: E402

DESTINO = Path(__file__).resolve().parents[1] / "app" / "data" / "trazados.json"


def main() -> None:
    agencias = {a["nombre"]: (a["lat"], a["lng"]) for a in AGENCIAS}
    barrios = {(b["agencia"], b["nombre"]): (b["lat"], b["lng"]) for b in BARRIOS}
    tramos = []
    for ruta in RUTAS:
        puntos = [agencias[ruta["agencia"]]] + [barrios[(ruta["agencia"], p[0])] for p in ruta["paradas"]]
        for origen, destino in zip(puntos, puntos[1:]):
            url = (
                "https://router.project-osrm.org/route/v1/driving/"
                f"{origen[1]},{origen[0]};{destino[1]},{destino[0]}?overview=full&geometries=geojson"
            )
            peticion = urllib.request.Request(url, headers={"User-Agent": "geo-seed-script/1.0"})
            with urllib.request.urlopen(peticion, timeout=30) as respuesta:
                ruta_osrm = json.load(respuesta)["routes"][0]
            puntos_via = [[round(lat, 6), round(lng, 6)] for lng, lat in ruta_osrm["geometry"]["coordinates"]]
            tramos.append({"origen": origen, "destino": destino, "puntos": puntos_via})
            print(ruta["agencia"], origen, "->", destino, len(puntos_via), "puntos", round(ruta_osrm["distance"]), "m")
            time.sleep(1)
    DESTINO.write_text(json.dumps(tramos, separators=(",", ":")), encoding="utf-8")


if __name__ == "__main__":
    main()
