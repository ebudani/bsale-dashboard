"""
build_talleres.py - arma data/talleres.json (pagina "Talleres" del tablero general) a partir del Google Sheet
"Talleres consolidados Eugenia 2026 - asistentes" (Drive, corte 21-12-2026), hoja "Detalle de eventos".

Solo guarda cifras AGREGADAS por evento (cantidad de asistentes confirmados e inscritos sin registro). No
copia nombres de asistentes, RUT, correos, telefonos ni gastos: data/*.json es publico en el sitio, aunque la
pagina tenga PIN, y el archivo de gastos es de acceso restringido.

Uso: python scripts/build_talleres.py ruta/al/Talleres_consolidados_asistentes.xlsx
"""
import datetime
import json
import os
import re
import sys

import openpyxl

OUT_FILE = os.path.join(os.path.dirname(__file__), "..", "data", "talleres.json")
SOURCE = "Talleres consolidados Eugenia 2026 - asistentes (Drive, corte 30-12-2026)"
CORTE = "2026-12-30"


def slug(texto):
    return re.sub(r"[^a-z0-9]+", "-", texto.lower()).strip("-")


def fecha(v):
    if isinstance(v, datetime.datetime):
        return v
    m = re.match(r"\s*(\d{1,2})-(\d{1,2})-(\d{4})", str(v or ""))
    return datetime.datetime(int(m.group(3)), int(m.group(2)), int(m.group(1))) if m else None


def cantidad(v):
    """(numero, estado): 'confirmados' | 'no_aplica' (evento de terceros sin listado propio) | 'pendiente'."""
    if isinstance(v, (int, float)):
        return int(v), "confirmados"
    s = str(v or "").strip().lower()
    return None, ("no_aplica" if s.startswith("no aplica") else "sin_datos" if s.startswith("sin datos") else "pendiente")


def main(path):
    wb = openpyxl.load_workbook(path, data_only=True)
    eventos, filas = [], []
    # los eventos como invitados pueden venir en su propia hoja (desde el 30-12-2026)
    for hoja in ("Detalle de eventos", "Eventos como invitados"):
        if hoja in wb.sheetnames:
            rows = wb[hoja].iter_rows(values_only=True)
            ix = {str(h).strip(): i for i, h in enumerate(next(rows)) if h}
            filas += [r for r in rows]
    for r in filas:
        if not r[ix["Evento"]]:
            continue
        f = fecha(r[ix["Fecha"]])
        assert f, r
        n, estado = cantidad(r[ix["Cantidad de asistentes (confirmados)"]])
        sin_reg = r[ix["Inscritos sin registro de asistencia"]]
        eventos.append({
            "id": slug(str(r[ix["Evento"]])),
            "nombre": str(r[ix["Evento"]]).strip(),
            "fecha": f.strftime("%Y-%m-%d"),
            "tipo": "Organizado" if str(r[ix["Tipo de evento"]]).startswith("Organizado") else "Invitados",
            "producto": str(r[ix["Producto"]] or "Por confirmar").strip(),
            "asistentes": n,
            "estado_asistentes": estado,
            "sin_registro": int(sin_reg) if isinstance(sin_reg, (int, float)) else 0,
        })
    eventos.sort(key=lambda e: (e["fecha"], e["nombre"]))
    data = {
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "fuente": SOURCE,
        "corte": CORTE,
        "eventos": eventos,
    }
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    org = [e for e in eventos if e["tipo"] == "Organizado"]
    print(f"{len(eventos)} eventos ({len(org)} organizados, {len(eventos) - len(org)} como invitados) · "
          f"{sum(e['asistentes'] or 0 for e in eventos)} asistentes confirmados · "
          f"{sum(e['sin_registro'] for e in eventos)} inscritos sin registro -> {OUT_FILE}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
