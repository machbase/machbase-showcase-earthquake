"""Write station metadata and the USGS catalog (with match results) into Machbase Neo.

Tables: EQ_STATION (stations) and USGS_EVENT (official catalog, for the comparison layer).
Usage: python load_meta.py [DAY]   (run after compare.py)
"""
import sys

import pandas as pd

import config as C
import neo

DAY = sys.argv[1] if len(sys.argv) > 1 else C.DAY


def write(table: str, rows: list[str]) -> None:
    if not rows:
        return
    r = neo._session.post(f"{C.NEO}/db/write/{table}?timeformat=ns", data="\n".join(rows).encode(),
                          headers={"Content-Type": "text/csv"}, timeout=120)
    j = r.json()
    if not j.get("success"):
        raise RuntimeError(f"{table}: {j}")


def main():
    neo.execute("CREATE TABLE IF NOT EXISTS EQ_STATION (name VARCHAR(20), lat DOUBLE, lon DOUBLE, elev DOUBLE)")
    neo.execute("DELETE FROM EQ_STATION")
    st = pd.read_csv(C.STATION_DIR / f"{DAY} {C.NETWORK} Stations.txt", sep="|")
    st.columns = [c.strip().lstrip("#").strip() for c in st.columns]
    st = st.drop_duplicates("Station")
    write("EQ_STATION", [f"{r.Network}.{r.Station},{r.Latitude},{r.Longitude},{r.Elevation}" for r in st.itertuples()])

    neo.execute("CREATE TABLE IF NOT EXISTS USGS_EVENT (id VARCHAR(40), origin DATETIME, lat DOUBLE, lon DOUBLE, "
                "depth DOUBLE, mag DOUBLE, type VARCHAR(20), place VARCHAR(80), det_id VARCHAR(40))")
    cmp_path = C.DETECTION_DIR / f"{DAY} USGS Comparison.csv"
    u = pd.read_csv(cmp_path) if cmp_path.exists() else pd.read_csv(C.CATALOG_DIR / f"{DAY} USGS Catalog.csv")
    cat = pd.read_csv(C.CATALOG_DIR / f"{DAY} USGS Catalog.csv").set_index("id")
    ids = u["usgs_id"] if "usgs_id" in u else u["id"]
    a = int(pd.Timestamp(DAY, tz="UTC").value)
    neo.execute(f"DELETE FROM USGS_EVENT WHERE origin >= {a} AND origin < {a + 86400 * 10**9}")
    rows = []
    for k, i in enumerate(ids):
        c = cat.loc[i]
        det = u["det_id"].iloc[k] if "det_id" in u and pd.notna(u["det_id"].iloc[k]) else ""
        place = str(c["place"]).replace(",", " ")
        rows.append(f"{i},{pd.Timestamp(c['time']).value},{c['latitude']},{c['longitude']},{c['depth']},"
                    f"{c['mag']},{c['type']},{place},{det}")
    write("USGS_EVENT", rows)
    print(f"EQ_STATION {len(st)} rows, USGS_EVENT {len(rows)} rows")


if __name__ == "__main__":
    main()
