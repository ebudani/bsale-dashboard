"""
build_talleres_conversion.py - para cada mes de talleres 2026: cuantos asistentes hubo, cuantos eran clientes nuevos,
cuantos compraron despues, cuantos aumentaron sus compras y cuantos NO volvieron a comprar (red flag).

Cruza la lista de asistentes confirmados (Google Sheet "Talleres consolidados Eugenia 2026 - asistentes", hoja
"Asistentes por evento") con las facturas de Bsale (data/facturas.json + data/ventas.json), por RUT de la cuenta.

Reglas (una cuenta = un RUT; en cada mes se cuenta una sola vez, con la fecha de su primer taller de ese mes):
  - Ventana de comparacion: hasta 90 dias antes y 90 dias desde el taller (si aun no pasaron 90 dias, la misma
    cantidad de dias antes y despues; con menos de 21 dias el caso queda "muy reciente" y no se evalua).
  - "Ya era cliente": tiene alguna factura anterior al taller (los datos parten en enero de 2025).
      compro mas = ventas netas de la ventana posterior > 110% de la anterior; igual o menos = el resto;
      NO volvio = ninguna compra despues del taller (red flag).
  - "Nuevo": sin facturas antes del taller. "Compro" = convirtio; "sin compra" = aun no compra.
  - "Sin RUT": asistentes sin RUT en la lista, no se pueden cruzar.
  Si el RUT no esta en Bsale pero el nombre de la cuenta coincide exactamente con el de un cliente, se usa ese cliente.

Salidas:
  - data/talleres_conversion.json: una fila por cuenta y evento, con el NOMBRE de la cuenta (el de Bsale, o la razon social
    de la lista) pero sin RUT, telefonos ni correos ni nombres de personas. Se publica en el sitio (descargable sin PIN).
  - (opcional) --excel ruta.xlsx: listas con nombres, RUT y vendedora para dar seguimiento. PRIVADO: no se publica.

Uso: python scripts/build_talleres_conversion.py asistentes.xlsx [--excel salida.xlsx]
"""
import collections
import datetime
import json
import os
import re
import sys
import unicodedata

import openpyxl

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "..", "data")
OUT_FILE = os.path.join(DATA, "talleres_conversion.json")
VENTANA = 90
MIN_DIAS = 21
UMBRAL_MAS = 1.10

CATS = ["nuevo_compro", "cliente_mas", "cliente_igual", "cliente_no_volvio", "nuevo_sin_compra", "muy_reciente", "sin_rut"]
CAT_TXT = {
    "nuevo_compro": "Nuevo · compró",
    "cliente_mas": "Ya cliente · compró más",
    "cliente_igual": "Ya cliente · compró igual o menos",
    "cliente_no_volvio": "Ya cliente · NO volvió a comprar",
    "nuevo_sin_compra": "Sin compra aún",
    "muy_reciente": "Muy reciente (menos de 21 días)",
    "sin_rut": "Sin RUT",
}


def norm_rut(s):
    m = re.search(r"(\d{1,2}\.?\d{3}\.?\d{3})\s*-\s*([\dkK])", str(s or ""))
    return (m.group(1).replace(".", "") + "-" + m.group(2).upper()) if m else None


def norm_nombre(s):
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _fecha(v):
    if isinstance(v, datetime.datetime):
        return v.date()
    m = re.match(r"\s*(\d{1,2})-(\d{1,2})-(\d{4})", str(v or ""))
    return datetime.date(int(m.group(3)), int(m.group(2)), int(m.group(1))) if m else None


def cargar(path_asist):
    wb = openpyxl.load_workbook(path_asist, data_only=True)
    eventos = {}
    detalle = []
    for hoja in ("Detalle de eventos", "Eventos como invitados"):
        if hoja in wb.sheetnames:
            rows = wb[hoja].iter_rows(values_only=True)
            ix = {str(h).strip(): i for i, h in enumerate(next(rows)) if h}
            detalle += list(rows)
    for r in detalle:
        if r[0]:
            n = r[ix["Cantidad de asistentes (confirmados)"]]
            eventos[str(r[0]).strip()] = {"fecha": _fecha(r[ix["Fecha"]]), "tipo": str(r[ix["Tipo de evento"]]),
                                          "producto": str(r[ix["Producto"]]), "n": int(n) if isinstance(n, (int, float)) else None}
    filas = []
    rows = wb["Asistentes por evento"].iter_rows(values_only=True)
    ix = {str(h).strip(): i for i, h in enumerate(next(rows)) if h}
    for r in rows:
        if not r[0] or not str(r[ix["Asistencia"]] or "").strip().lower().startswith("confirmada"):
            continue
        filas.append({"evento": str(r[ix["Evento"]]).strip(), "fecha": _fecha(r[ix["Fecha"]]), "persona": str(r[ix["Nombre y apellido"]] or "").strip(),
                      "cuenta": str(r[ix["Cuenta o razón social"]] or "").strip(), "rut": norm_rut(r[ix["RUT"]])})
    return eventos, filas


def cargar_ventas():
    V = json.load(open(os.path.join(DATA, "ventas.json"), encoding="utf-8"))
    F = json.load(open(os.path.join(DATA, "facturas.json"), encoding="utf-8"))["months"]
    rut_de = {c: norm_rut(m.get("rut")) for c, m in V["clients"].items()}
    por_rut = collections.defaultdict(list)       # rut -> [(fecha, neto)]
    for filas in F.values():
        for num, tipo, f, cid, tx, ll, total in filas:
            r = rut_de.get(cid)
            if r:
                por_rut[r].append((datetime.date.fromisoformat(f), total))
    nombres = {}                                    # nombre normalizado -> rut (solo si es unico)
    cuentan = collections.Counter(norm_nombre(m.get("name")) for m in V["clients"].values())
    for c, m in V["clients"].items():
        if rut_de.get(c) and cuentan[norm_nombre(m.get("name"))] == 1:
            nombres[norm_nombre(m.get("name"))] = rut_de[c]
    corte = max(f for lst in por_rut.values() for f, _ in lst)
    return V, por_rut, nombres, rut_de, corte


def evaluar(fecha_ref, compras, corte):
    """-> (categoria, detalle) para una cuenta que asistio el dia fecha_ref."""
    dias = (corte - fecha_ref).days
    if dias < MIN_DIAS:      # todavia no se compara antes/despues, pero si se anota si ya compro desde el taller
        desde = [(f, t) for f, t in compras if fecha_ref <= f <= corte]
        return "muy_reciente", {"primera_compra_despues": min((f for f, t in desde if t > 0), default=None), "neto_hasta_corte": sum(t for f, t in desde)}
    L = min(VENTANA, dias)
    ini = fecha_ref - datetime.timedelta(days=L)
    fin = fecha_ref + datetime.timedelta(days=L)
    antes_hist = [c for c in compras if c[0] < fecha_ref and c[1] > 0]
    despues = [c for c in compras if fecha_ref <= c[0] <= corte]
    neto_antes = sum(t for f, t in compras if ini <= f < fecha_ref)
    neto_desp = sum(t for f, t in compras if fecha_ref <= f < fin)
    det = {"ventana_dias": L, "neto_antes": neto_antes, "neto_despues": neto_desp,
           "ultima_compra_antes": max((f for f, _ in antes_hist), default=None),
           "primera_compra_despues": min((f for f, t in despues if t > 0), default=None),
           "neto_hasta_corte": sum(t for f, t in despues)}
    compro_despues = any(t > 0 for f, t in despues)
    if antes_hist:
        if not compro_despues:
            return "cliente_no_volvio", det
        return ("cliente_mas" if neto_desp > neto_antes * UMBRAL_MAS else "cliente_igual"), det
    return ("nuevo_compro" if compro_despues else "nuevo_sin_compra"), det


def analizar(path_asist):
    eventos, filas = cargar(path_asist)
    V, por_rut, nombres, rut_de, corte = cargar_ventas()
    ruts_bsale = set(rut_de.values())
    meses = collections.OrderedDict()
    por_evento = {}                                  # (rut, evento) -> {fecha, personas}
    sin_rut_ev = collections.Counter()               # evento -> personas sin RUT
    for f in sorted(filas, key=lambda f: f["fecha"]):
        m = meses.setdefault(f["fecha"].strftime("%Y-%m"), {"personas": 0, "sin_rut": 0, "cuentas": {}, "eventos": set()})
        m["personas"] += 1
        m["eventos"].add(f["evento"])
        rut = f["rut"]
        via_nombre = False
        if rut and rut not in ruts_bsale and ";" not in f["cuenta"] and norm_nombre(f["cuenta"]) in nombres:
            rut, via_nombre = nombres[norm_nombre(f["cuenta"])], True
        if not rut:
            m["sin_rut"] += 1
            sin_rut_ev[f["evento"]] += 1
            continue
        pe = por_evento.setdefault((rut, f["evento"]), {"fecha": f["fecha"], "personas": 0, "cuenta": ""})
        pe["personas"] += 1
        pe["cuenta"] = pe["cuenta"] or f["cuenta"]
        c = m["cuentas"].setdefault(rut, {"fecha": f["fecha"], "eventos": [], "personas": [], "cuenta": f["cuenta"], "en_bsale": rut in ruts_bsale, "via_nombre": via_nombre})
        c["eventos"].append(f["evento"])
        c["personas"].append(f["persona"])
        c["fecha"] = min(c["fecha"], f["fecha"])
    out = {}
    for clave, m in meses.items():
        cnt = collections.Counter()
        for rut, c in m["cuentas"].items():
            c["cat"], c["det"] = evaluar(c["fecha"], por_rut.get(rut, []), corte)
            cnt[c["cat"]] += 1
        cnt["sin_rut"] = m["sin_rut"]
        evs = [e for e in m["eventos"]]
        oficiales = sum(eventos[e]["n"] or 0 for e, ev in eventos.items() if ev["fecha"].strftime("%Y-%m") == clave)
        ultimo = max(eventos[e]["fecha"] for e in evs)
        out[clave] = {"asistentes": oficiales, "personas_lista": m["personas"], "cuentas": len(m["cuentas"]),
                      "en_bsale": sum(1 for c in m["cuentas"].values() if c["en_bsale"]),
                      "ventana_completa": (corte - ultimo).days >= VENTANA,
                      "cat": {k: cnt.get(k, 0) for k in CATS}, "_cuentas": m["cuentas"]}
    eventos_eval = []
    for (rut, evento), pe in por_evento.items():
        cat, det = evaluar(pe["fecha"], por_rut.get(rut, []), corte)
        eventos_eval.append({"rut": rut, "evento": evento, "fecha": pe["fecha"], "personas": pe["personas"], "cat": cat, "det": det, "en_bsale": rut in ruts_bsale, "cuenta": pe["cuenta"]})
    return out, corte, V, por_rut, eventos, eventos_eval, sin_rut_ev


MESES_TXT = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]


def filas_anonimas(res_ev, sin_rut_ev, corte, V, eventos, filas_lista):
    """Una fila por cuenta y evento, SIN nombre ni RUT (id interno al azar de la corrida): la pagina arma con esto los
    numeros segun los filtros (vendedora, producto, tipo, mes). Las personas sin RUT (o sin lista) van como filas aparte."""
    por_cuenta = collections.defaultdict(list)
    for cid, m in V["clients"].items():
        r = norm_rut(m.get("rut"))
        if r:
            por_cuenta[r].append(cid)
    vend = {c: re.sub(r"\s+", " ", str(v or "")).strip() for c, v in V["client_vendor"].items()}
    # nombres de las personas de la lista (solo "Nombre y apellido"; sin RUT, telefono ni correo)
    pers_por, sin_rut_nom = collections.defaultdict(list), collections.defaultdict(list)
    for f in filas_lista:
        if f["persona"]:
            (pers_por[(f["rut"], f["evento"])] if f["rut"] else sin_rut_nom[f["evento"]]).append(re.sub(r"\s+", " ", f["persona"]).strip())
    ids, rows = {}, []
    for e in sorted(res_ev, key=lambda e: (e["fecha"], e["rut"], e["evento"])):
        i = ids.setdefault(e["rut"], len(ids) + 1)
        cids = por_cuenta.get(e["rut"], [])
        cid = next((x for x in cids if x in vend), cids[0] if cids else None)
        ev = eventos[e["evento"]]
        meta = V["clients"].get(cid, {}) if cid else {}
        nombre = re.sub(r"\s+", " ", (meta.get("name") or "").strip())
        if not nombre and e["cuenta"] and ";" not in e["cuenta"] and norm_rut(e["cuenta"]) is None:
            nombre = re.sub(r"\s+", " ", e["cuenta"]).strip()      # razon social de la lista (si solo hay persona, no se publica)
        es_persona = False
        if not nombre and pers_por.get((e["rut"], e["evento"])):
            nombre, es_persona = " / ".join(pers_por[(e["rut"], e["evento"])]), True      # profesional que no es cliente: nombre de la persona
        d = e["det"]
        rows.append({"i": i, "n": nombre or None, **({"pf": 1} if es_persona else {}), "e": e["evento"], "f": e["fecha"].isoformat(), "pr": ev["producto"],
                     "na": round(d.get("neto_antes") or 0), "nd": round(d.get("neto_despues") or 0),
                     "pc": d["primera_compra_despues"].isoformat() if d.get("primera_compra_despues") else None, "nt": round(d.get("neto_hasta_corte") or 0),
                     "ua": d["ultima_compra_antes"].isoformat() if d.get("ultima_compra_antes") else None,
                     "t": "Organizado" if ev["tipo"].startswith("Organizado") else "Invitados",
                     "v": (vend.get(cid, "Sin asignar") if cid else "No está en Bsale"), "c": e["cat"], "p": e["personas"],
                     "a": 1 if (e["cat"] == "cliente_no_volvio" and e["det"]["neto_antes"] > 0) else 0})
    # personas sin RUT en la lista, y asistentes oficiales que no tienen lista (p.ej. Viña del Mar, Jornada Maugeri)
    listados = collections.Counter(f["evento"] for f in filas_lista)
    for nombre, ev in eventos.items():
        if not ev["n"]:
            continue
        sin_rut = sin_rut_ev.get(nombre, 0)
        sin_lista = max(0, ev["n"] - listados.get(nombre, 0))
        nom = sin_rut_nom.get(nombre, [])
        for k in range(sin_rut + sin_lista):
            rows.append({"i": None, "e": nombre, **({"n": nom[k]} if k < sin_rut and k < len(nom) else {}), "f": ev["fecha"].isoformat(), "pr": ev["producto"],
                         "t": "Organizado" if ev["tipo"].startswith("Organizado") else "Invitados", "v": "Sin dato", "c": "sin_rut", "p": 1, "a": 0})
    return {
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "corte": corte.isoformat(), "ventana_dias": VENTANA, "min_dias": MIN_DIAS, "filas": rows,
    }


def escribir_excel(path, res, corte, V, por_rut, eventos):
    """Excel PRIVADO con nombres, RUT y vendedora de cada cuenta (para dar seguimiento). No se publica."""
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
    por_cuenta = collections.defaultdict(list)
    for cid, m in V["clients"].items():
        r = norm_rut(m.get("rut"))
        if r:
            por_cuenta[r].append(cid)
    vend = {c: re.sub(r"\s+", " ", str(v or "")).strip() for c, v in V["client_vendor"].items()}
    filas = []
    for k, m in res.items():
        for rut, c in m["_cuentas"].items():
            cids = por_cuenta.get(rut, [])
            cid = next((x for x in cids if x in vend), cids[0] if cids else None)
            meta = V["clients"].get(cid, {}) if cid else {}
            d = c["det"]
            prod = ", ".join(sorted({eventos[e]["producto"] for e in c["eventos"]}))
            filas.append([k, c["fecha"], "; ".join(dict.fromkeys(c["eventos"])), prod, (meta.get("name") or c["cuenta"] or "").strip(), rut,
                          vend.get(cid, "Sin asignar") if cid else "No está en Bsale", "; ".join(dict.fromkeys(c["personas"])), meta.get("phone") or "",
                          CAT_TXT[c["cat"]], d.get("ultima_compra_antes"), d.get("neto_antes"), d.get("neto_despues"), d.get("primera_compra_despues"),
                          ("Sí" if d.get("neto_antes", 0) > 0 else "No") if c["cat"] == "cliente_no_volvio" else None])
    sin_rut = []
    return filas


def excel_privado(path, res, corte, V, por_rut, eventos, ruts_sin):
    from openpyxl import Workbook
    from openpyxl.styles import Alignment, Font, PatternFill
    from openpyxl.utils import get_column_letter
    filas = escribir_excel(path, res, corte, V, por_rut, eventos)
    wb = Workbook()
    F_B, F_H = Font(name="Arial", size=10, bold=True), Font(name="Arial", size=10, bold=True, color="FFFFFF")
    F = Font(name="Arial", size=10)
    NAVY, ROJO = PatternFill("solid", fgColor="0F2547"), PatternFill("solid", fgColor="FDE2E2")
    cols = [("Mes", 9), ("Fecha del taller", 13), ("Evento(s)", 44), ("Producto", 20), ("Cuenta", 40), ("RUT", 13), ("Vendedora", 18),
            ("Asistente(s)", 34), ("Teléfono", 14), ("Qué pasó después del taller", 34), ("Última compra antes", 14),
            ("Compras netas antes ($)", 16), ("Compras netas después ($)", 16), ("1ª compra desde el taller", 15), ("¿Compraba en los 90 días previos?", 18)]
    pesos = '"$"#,##0;-"$"#,##0;"-"'

    def hoja(nombre, rows, titulo=None):
        ws = wb.create_sheet(nombre)
        for i, (h, w) in enumerate(cols, 1):
            c = ws.cell(1, i, h); c.font, c.fill = F_H, NAVY; c.alignment = Alignment(wrap_text=True, vertical="center")
            ws.column_dimensions[get_column_letter(i)].width = w
        ws.row_dimensions[1].height = 32
        for r, fila in enumerate(rows, 2):
            for i, v in enumerate(fila, 1):
                c = ws.cell(r, i, v); c.font = F
                c.alignment = Alignment(vertical="center", wrap_text=i in (3, 5, 8))
                if i in (2, 11, 14) and v: c.number_format = "dd-mm-yyyy"
                if i in (12, 13): c.number_format = pesos
                if i in (6, 9): c.number_format = "@"
            if "NO volvió" in str(fila[9]):
                for i in range(1, len(cols) + 1): ws.cell(r, i).fill = ROJO
        ws.freeze_panes = "A2"
        ws.auto_filter.ref = f"A1:{get_column_letter(len(cols))}{max(len(rows), 1) + 1}"
        return ws

    ws0 = wb.active; ws0.title = "Resumen"
    hoja("Detalle", filas)
    hoja("Red flag - no volvieron", [f for f in filas if "NO volvió" in f[9]])
    hoja("Nuevos que compraron", [f for f in filas if f[9].startswith("Nuevo")])
    hoja("Ya clientes compraron más", [f for f in filas if "compró más" in f[9]])
    hoja("Sin compra aún", [f for f in filas if f[9].startswith("Sin compra")])
    ultima = len(filas) + 1
    ws0["A1"] = "Talleres 2026: ¿convirtieron y siguieron comprando?"; ws0["A1"].font = Font(name="Arial", size=14, bold=True)
    ws0["A2"] = f"Cuentas por mes (una cuenta cuenta una vez por mes). Facturas de Bsale hasta el {corte.strftime('%d-%m-%Y')}. Los conteos usan fórmulas sobre la hoja Detalle."
    ws0["A2"].font = F
    heads = ["Mes", "Asistentes", "Cuentas con RUT"] + [CAT_TXT[c] for c in CATS if c not in ("sin_rut", "muy_reciente")] + ["Muy reciente", "Sin RUT (personas)"]
    for i, h in enumerate(heads, 1):
        c = ws0.cell(4, i, h); c.font, c.fill = F_H, NAVY; c.alignment = Alignment(wrap_text=True, vertical="center", horizontal="center")
        ws0.column_dimensions[get_column_letter(i)].width = 16 if i > 1 else 10
    ws0.row_dimensions[4].height = 46
    orden_cat = ["nuevo_compro", "cliente_mas", "cliente_igual", "cliente_no_volvio", "nuevo_sin_compra"]
    r = 5
    for k, m in res.items():
        y, mm = k.split("-")
        ws0.cell(r, 1, f"{MESES_TXT[int(mm) - 1]}-{y[2:]}").font = F
        ws0.cell(r, 2, m["asistentes"]).font = F
        ws0.cell(r, 3, f'=COUNTIF(Detalle!$A$2:$A${ultima},"{k}")').font = F
        for j, cat in enumerate(orden_cat, 4):
            c = ws0.cell(r, j, f'=COUNTIFS(Detalle!$A$2:$A${ultima},"{k}",Detalle!$J$2:$J${ultima},"{CAT_TXT[cat]}")'); c.font = F_B if cat == "cliente_no_volvio" else F
            if cat == "cliente_no_volvio": c.fill = ROJO
        ws0.cell(r, 9, f'=COUNTIFS(Detalle!$A$2:$A${ultima},"{k}",Detalle!$J$2:$J${ultima},"{CAT_TXT["muy_reciente"]}")').font = F
        ws0.cell(r, 10, m["cat"]["sin_rut"]).font = F
        r += 1
    ws0.cell(r, 1, "Total").font = F_B
    for j in range(2, 11):
        col = get_column_letter(j)
        c = ws0.cell(r, j, f"=SUM({col}5:{col}{r - 1})"); c.font = F_B
    r += 2
    notas = ["Cómo leerlo",
             "Nuevo · compró: no tenía facturas antes del taller y compró desde esa fecha (convirtió).",
             "Ya cliente: tenía facturas antes. Compró más = ventas netas de los 90 días posteriores > 110% de los 90 anteriores.",
             "NO volvió a comprar (rojo): era cliente y no tiene ninguna compra desde el taller. La columna final indica si compraba en los 90 días previos.",
             "Sin compra aún: no tenía ni tiene facturas (incluye cuentas que no están en Bsale). Sin RUT: asistentes sin RUT en la lista.",
             "Octubre y noviembre todavía no cumplen 90 días: se comparan los días transcurridos; con menos de 21 días queda «Muy reciente».",
             "Si el RUT de la lista es personal y la cuenta factura con otro RUT, la compra no se detecta: los nuevos pueden estar subestimados."]
    for i, t in enumerate(notas):
        ws0.cell(r + i, 1, t).font = F_B if i == 0 else F
    ws0.page_setup.orientation = "landscape"
    wb.save(path)


if __name__ == "__main__":
    args = sys.argv[1:]
    if not args:
        sys.exit(__doc__)
    excel = args[args.index("--excel") + 1] if "--excel" in args else None
    res, corte, V, por_rut, eventos, res_ev, sin_rut_ev = analizar(args[0])
    _, filas_lista = cargar(args[0])
    print("corte de facturas:", corte)
    print(f"{'mes':8} {'asist':>5} {'lista':>5} {'cuentas':>7} {'enBsale':>7} | " + " ".join(f"{k[:9]:>9}" for k in CATS))
    for k, m in res.items():
        print(f"{k:8} {m['asistentes']:5} {m['personas_lista']:5} {m['cuentas']:7} {m['en_bsale']:7} | " + " ".join(f"{m['cat'][c]:9}" for c in CATS) + ("" if m["ventana_completa"] else "  (ventana abierta)"))
    datos = filas_anonimas(res_ev, sin_rut_ev, corte, V, eventos, filas_lista)
    with open(OUT_FILE, "w", encoding="utf-8") as f:
        json.dump(datos, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(datos['filas'])} filas anonimas ({sum(1 for r in datos['filas'] if r['i'])} cuenta-evento, "
          f"{sum(1 for r in datos['filas'] if not r['i'])} personas sin RUT o sin lista) -> {OUT_FILE}")
    if excel:
        excel_privado(excel, res, corte, V, por_rut, eventos, None)
        print("Excel privado:", excel)
