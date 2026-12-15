"""Download one day of waveforms (miniSEED), station metadata and the USGS catalog.

Usage: python download.py [DAY]
"""
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests

import config as C

DAY = sys.argv[1] if len(sys.argv) > 1 else C.DAY


def next_day(day: str) -> str:
    import datetime as dt
    return (dt.date.fromisoformat(day) + dt.timedelta(days=1)).isoformat()


def fetch_channel(sta: str, cha: str) -> str:
    out = C.WAVEFORM_DIR / f"{DAY} {C.NETWORK}.{sta}.{cha}.mseed"
    if out.exists() and out.stat().st_size > 0:
        return f"{out.name}: exists ({out.stat().st_size/1e6:.1f} MB)"
    params = dict(net=C.NETWORK, sta=sta, loc="*", cha=cha,
                  start=f"{DAY}T00:00:00", end=f"{next_day(DAY)}T00:00:00")
    for attempt in range(3):
        try:
            t0 = time.time()
            r = requests.get(C.DATASELECT, params=params, timeout=600)
            if r.status_code == 204:
                return f"{out.name}: NO DATA"
            r.raise_for_status()
            out.write_bytes(r.content)
            return f"{out.name}: {len(r.content)/1e6:.1f} MB in {time.time()-t0:.0f} s"
        except Exception as e:  # retry on network errors
            err = e
            time.sleep(5)
    return f"{out.name}: FAILED {err}"


def fetch_stations():
    out = C.STATION_DIR / f"{DAY} {C.NETWORK} Stations.txt"
    params = dict(net=C.NETWORK, sta=",".join(C.STATIONS), cha="HH?", level="channel",
                  format="text", starttime=f"{DAY}T00:00:00", endtime=f"{next_day(DAY)}T00:00:00")
    r = requests.get(C.STATION_WS, params=params, timeout=120)
    r.raise_for_status()
    out.write_text(r.text, encoding="utf-8")
    print(f"{out.name}: {len(r.text.splitlines())-1} channels")


def fetch_catalog():
    out = C.CATALOG_DIR / f"{DAY} USGS Catalog.csv"
    params = dict(format="csv", starttime=f"{DAY}T00:00:00", endtime=f"{next_day(DAY)}T00:00:00",
                  orderby="time-asc", **C.BOX)
    r = requests.get(C.USGS_EVENT, params=params, timeout=120)
    r.raise_for_status()
    out.write_text(r.text, encoding="utf-8")
    print(f"{out.name}: {len(r.text.splitlines())-1} events")


if __name__ == "__main__":
    for d in (C.WAVEFORM_DIR, C.STATION_DIR, C.CATALOG_DIR):
        d.mkdir(parents=True, exist_ok=True)
    fetch_stations()
    fetch_catalog()
    jobs = [(s, c) for s in C.STATIONS for c in C.CHANNELS]
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=4) as ex:
        for msg in ex.map(lambda j: fetch_channel(*j), jobs):
            print(msg, flush=True)
    print(f"done in {time.time()-t0:.0f} s")
