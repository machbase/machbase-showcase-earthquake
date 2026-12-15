"""Ingest the downloaded miniSEED files into Machbase Neo.

Table SEISMIC: one row per sample.
  name  = network.station.channel (for example CI.PALA.HHZ)
  time  = sample time (ns)
  value = raw counts
  hf    = 2-15 Hz band-pass of the raw counts (causal filter, computed at ingest)
Rollups (1 s): value (waveform overview) and hf (event energy for detection).

Usage: python ingest.py [DAY] [--workers N] [--reset]
"""
import argparse
import json
import time
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import obspy

import config as C
import neo
import seismo

CHUNK = 500_000  # rows for each HTTP append request


def create_table(reset: bool) -> None:
    if reset:
        try:
            neo.execute(f"DROP TABLE {C.TABLE} CASCADE")
        except RuntimeError as e:
            print("drop:", e)
    neo.execute(
        f"CREATE TAG TABLE IF NOT EXISTS {C.TABLE} ("
        "name VARCHAR(40) PRIMARY KEY, time DATETIME BASETIME, value DOUBLE SUMMARIZED, hf DOUBLE)")
    for col in ("VALUE", "HF"):
        try:
            neo.execute(f"CREATE ROLLUP _{C.TABLE}_{col}_1S ON {C.TABLE}({col}) INTERVAL 1 SEC")
        except RuntimeError as e:
            if "exist" not in str(e).lower():
                raise


def ingest_file(path: str) -> dict:
    t0 = time.time()
    st = obspy.read(path)
    st.merge(method=1)          # remove overlaps, gaps become masked
    st = st.split()             # continuous segments only
    rows = 0
    for tr in st:
        name = f"{tr.stats.network}.{tr.stats.station}.{tr.stats.channel}"
        start = tr.stats.starttime.ns
        step = round(1e9 / tr.stats.sampling_rate)
        raw = tr.data.astype(np.float64)
        hf = np.round(seismo.bandpass(raw, tr.stats.sampling_rate, 2.0, 15.0), 1)
        vals = tr.data.tolist()
        hfs = hf.tolist()
        for i in range(0, len(vals), CHUNK):
            n = min(CHUNK, len(vals) - i)
            body = "\n".join(
                f"{name},{start + (i + k) * step},{vals[i + k]},{hfs[i + k]}" for k in range(n)
            ).encode()
            neo.append_csv(C.TABLE, body)
            rows += n
    return {"file": path.rsplit("\\", 1)[-1].rsplit("/", 1)[-1], "rows": rows,
            "segments": len(st), "seconds": round(time.time() - t0, 1)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("day", nargs="?", default=C.DAY)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--reset", action="store_true")
    a = ap.parse_args()

    create_table(a.reset)
    files = sorted(str(p) for p in C.WAVEFORM_DIR.glob(f"{a.day} *.mseed"))
    print(f"{len(files)} files, {a.workers} workers", flush=True)
    t0 = time.time()
    results = []
    with ProcessPoolExecutor(max_workers=a.workers) as ex:
        for r in ex.map(ingest_file, files):
            results.append(r)
            print(r, flush=True)
    wall = time.time() - t0
    total = sum(r["rows"] for r in results)
    summary = {"day": a.day, "files": len(files), "rows": total, "wall_seconds": round(wall, 1),
               "rows_per_second": round(total / wall), "workers": a.workers, "chunk_rows": CHUNK}
    print(summary)
    C.REPORT_DIR.mkdir(parents=True, exist_ok=True)
    out = C.REPORT_DIR / f"{a.day} Ingest Run.json"
    out.write_text(json.dumps({"summary": summary, "files": results}, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
