"""Stáhne zeměpisné zóny UAS z AIM ŘLP ČR a rozřeže je na dlaždice pro web.

Výstup: site/zony/<ix>_<iy>.json (dlaždice 0,1° x 0,1°) a site/zony/index.json.
Spouští se v GitHub Actions (měsíčně, podle cyklu AIRAC) nebo ručně:
    python scripts/build_zones.py [cesta_k_zipu]
"""
import io, json, math, os, re, sys, zipfile, urllib.request
from collections import defaultdict
import ijson
from shapely.geometry import shape, box, mapping
from shapely.validation import make_valid

PAGE = "https://aim.rlp.cz/?lang=cz&p=uas-gz"
OUT = os.path.join(os.path.dirname(__file__), "..", "site", "zony")
STEP = 0.1          # velikost dlaždice ve stupních
TOL = 0.00002       # zjednodušení hranic (~1,5 m)
ND = 5              # desetinná místa souřadnic (~1 m)


def find_zip_url():
    html = urllib.request.urlopen(urllib.request.Request(PAGE, headers={"User-Agent": "domsi-dron"}), timeout=60).read().decode("utf-8", "ignore")
    m = re.search(r'(?:https://aim\.rlp\.cz/)?(data/uas/[^"\']+?/actual/geozones_geojson\.zip)', html)
    if not m:
        sys.exit("Na stránce ŘLP jsem nenašel odkaz na geozones_geojson.zip")
    return "https://aim.rlp.cz/" + m.group(1)


def clean(geom):
    """Odstraní degenerované prstence (méně než 4 body), které ve zdrojových datech občas jsou."""
    t, c = geom.get("type"), geom.get("coordinates")
    poly = lambda rings: [r for r in rings if len(r) >= 4] if rings and len(rings[0]) >= 4 else []
    if t == "Polygon":
        return {"type": t, "coordinates": poly(c)}
    if t == "MultiPolygon":
        return {"type": t, "coordinates": [q for q in (poly(x) for x in c) if q]}
    return geom


def rnd(c):
    if isinstance(c[0], (int, float)):
        return [round(c[0], ND), round(c[1], ND)]
    return [rnd(x) for x in c]


def main():
    if len(sys.argv) > 1:
        zf = zipfile.ZipFile(sys.argv[1])
        src = sys.argv[1]
    else:
        src = find_zip_url()
        print("Stahuji", src, flush=True)
        data = urllib.request.urlopen(urllib.request.Request(src, headers={"User-Agent": "domsi-dron"}), timeout=600).read()
        zf = zipfile.ZipFile(io.BytesIO(data))
    os.makedirs(OUT, exist_ok=True)
    tiles = defaultdict(list)
    pubs = defaultdict(lambda: {"n": 0, "files": set()})
    for name in zf.namelist():
        if not name.lower().endswith((".json", ".geojson")):
            continue
        print("Zpracovávám", name, flush=True)
        with zf.open(name) as f:
            for feat in ijson.items(f, "features.item", use_float=True):
                p = feat.get("properties") or {}
                pub = p.get("publication") or os.path.splitext(os.path.basename(name))[0]
                rec = [pub, p.get("ident") or "", p.get("vertical_limit") or ""]
                pubs[pub]["n"] += 1
                pubs[pub]["files"].add(os.path.basename(name))
                try:
                    g = shape(clean(feat["geometry"]))
                    if not g.is_valid:
                        g = make_valid(g)
                    g = g.simplify(TOL, preserve_topology=True)
                except Exception as e:  # vadná geometrie
                    print("  přeskakuji vadnou geometrii", pub, rec[1], e)
                    continue
                if g.is_empty:
                    continue
                x0, y0, x1, y1 = g.bounds
                for ix in range(math.floor(x0 / STEP), math.floor(x1 / STEP) + 1):
                    for iy in range(math.floor(y0 / STEP), math.floor(y1 / STEP) + 1):
                        b = box(ix * STEP, iy * STEP, (ix + 1) * STEP, (iy + 1) * STEP)
                        if not g.intersects(b):
                            continue
                        part = g if b.contains(g) else g.intersection(b)
                        polys = [q for q in getattr(part, "geoms", [part]) if q.geom_type in ("Polygon", "MultiPolygon")]
                        for q in polys:
                            m = mapping(q)
                            tiles[(ix, iy)].append(rec + [m["type"][0], rnd(m["coordinates"])])
    total = 0
    for (ix, iy), recs in tiles.items():
        s = json.dumps(recs, ensure_ascii=False, separators=(",", ":"))
        total += len(s)
        with open(os.path.join(OUT, f"{ix}_{iy}.json"), "w", encoding="utf-8") as f:
            f.write(s)
    m = re.search(r"/(\d{4})_(\d{2})_(\d{2})/", src)
    idx = {
        "zdroj": src,
        "vydani": f"{m.group(3)}. {m.group(2)}. {m.group(1)}" if m else "",
        "krok": STEP,
        "dlazdice": sorted(f"{a}_{b}" for a, b in tiles),
        "publikace": {k: {"n": v["n"], "soubory": sorted(v["files"])} for k, v in sorted(pubs.items())},
    }
    with open(os.path.join(OUT, "index.json"), "w", encoding="utf-8") as f:
        json.dump(idx, f, ensure_ascii=False, indent=1)
    print(f"Hotovo: {len(tiles)} dlaždic, {total/1e6:.1f} MB, publikace: {', '.join(sorted(pubs))}")


if __name__ == "__main__":
    main()
