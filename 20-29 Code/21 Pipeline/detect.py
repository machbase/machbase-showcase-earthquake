"""Detect and locate seismic events from the waveforms in Machbase Neo.

Steps:
 1. One rollup query for each vertical channel: 1-second energy of the 2-15 Hz signal.
 2. STA/LTA on the energy series. Triggers at 3 or more stations in 12 s make a candidate.
 3. For each candidate: read 60 s of samples (hf, value) for all channels.
 4. Pick P (vertical), locate, pick S near the predicted time (horizontals), locate again.
 5. Estimate ML. Label likely blasts (shallow, daytime).
Output: CSV/JSON in "30-39 Results/32 Detections" and the tables EQ_EVENT and EQ_PICK in Neo.

Usage: python detect.py [DAY]
"""
import datetime as dt
import json
import math
import sys
import time
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

import config as C
import neo
import seismo as S

DAY = sys.argv[1] if len(sys.argv) > 1 else C.DAY
SR = 100.0
LOCAL_TZ = ZoneInfo("America/Los_Angeles")

# Coarse detection settings (1-second energy series)
STA_S, LTA_S = 2, 30
TRIG_ON = 6.0          # energy ratio (amplitude ratio about 2.4), tuned on 2026-10-26
COINC_WINDOW = 12.0    # s, largest P move-out in the network
MIN_STATIONS = 3       # back-projection and location checks reject noise

# Fine processing window around the first trigger
PRE_S, POST_S = 20.0, 40.0

timing = {}


MAX_RMS = 0.5          # s, reject solutions with a larger residual
MAX_ERR_H = 15.0       # km


def locate_robust(picks, coords, tt, lon0, lat0):
    """Locate. Then remove the worst pick while it is an outlier, and locate again."""
    loc = S.locate(picks, coords, tt, lon0, lat0)
    for _ in range(10):
        if loc is None:
            return None, picks
        key, res = max(loc.residuals.items(), key=lambda kv: abs(kv[1]))
        if abs(res) <= (0.5 if key.endswith(".P") else 0.8):
            break
        rest = [p for p in picks if f"{p.station}.{p.phase}" != key]
        if sum(p.phase == "P" for p in rest) < 4:
            return None, picks
        picks = rest
        loc = S.locate(picks, coords, tt, lon0, lat0)
    return loc, picks


def load_stations() -> tuple[dict, dict]:
    path = C.STATION_DIR / f"{DAY} {C.NETWORK} Stations.txt"
    df = pd.read_csv(path, sep="|")
    df.columns = [c.strip().lstrip("#").strip() for c in df.columns]
    coords, scale = {}, {}
    for _, r in df.iterrows():
        coords[r["Station"]] = (float(r["Longitude"]), float(r["Latitude"]), float(r["Elevation"]))
        scale[f"{r['Network']}.{r['Station']}.{r['Channel']}"] = float(r["Scale"])
    return coords, scale


def day_range_ns(day: str) -> tuple[int, int]:
    d0 = dt.datetime.fromisoformat(day).replace(tzinfo=dt.timezone.utc)
    a = int(d0.timestamp()) * 10**9
    return a, a + 86400 * 10**9


def coarse_energy(stations: list[str]) -> dict[str, pd.Series]:
    """One rollup query for each vertical channel, in parallel. Return name -> energy series (index = epoch s).

    Measured 2026-12-08: 1.2 s. One query with name IN (12 tags) and GROUP BY name took 5.4 s for the same rows.
    """
    a, b = day_range_ns(DAY)
    names = [f"{C.NETWORK}.{s}.HHZ" for s in stations]
    t0 = time.time()
    df = neo.query_tags_df(names, lambda name: (
        f"SELECT ROLLUP('sec', 1, time) t, SUMSQ(hf) ss, SUM(hf) s, COUNT(hf) n "
        f"FROM {C.TABLE} WHERE name = '{name}' AND time >= {a} AND time < {b} "
        f"GROUP BY t ORDER BY t"))
    timing["coarse_query_s"] = round(time.time() - t0, 3)
    timing["coarse_rows_returned"] = len(df)
    df.columns = ["name", "t", "ss", "s", "n"]
    timing["coarse_samples_covered"] = int(df["n"].sum())
    out = {}
    for name, g in df.groupby("name"):
        e = g["ss"] / g["n"] - (g["s"] / g["n"]) ** 2
        out[name] = pd.Series(e.values, index=(g["t"].values // 10**9))
    return out


def triggers(energy: pd.Series) -> list[int]:
    """Trigger-on times (epoch s) from an energy series."""
    a = int(energy.index.min())
    full = np.zeros(int(energy.index.max()) - a + 1)
    full[energy.index.values - a] = energy.values
    c = np.concatenate([[0.0], np.cumsum(full)])
    n = len(full)
    i = np.arange(LTA_S + STA_S, n + 1)
    sta = (c[i] - c[i - STA_S]) / STA_S
    lta = (c[i - STA_S] - c[i - STA_S - LTA_S]) / LTA_S
    r = np.zeros(n)
    r[i - 1] = sta / np.maximum(lta, 1e-9)
    on = np.nonzero((r[1:] > TRIG_ON) & (r[:-1] <= TRIG_ON))[0] + 1
    out, last = [], -999
    for k in on:
        if k - last > 5:
            out.append(a + int(k) - STA_S + 1)  # start of the STA window
        last = k
    return out


def coincidence(trigs: dict[str, list[int]]) -> list[tuple[int, list[str]]]:
    items = sorted((t, s) for s, ts in trigs.items() for t in ts)
    events = []
    i = 0
    while i < len(items):
        t0 = items[i][0]
        group = [x for x in items[i:] if x[0] - t0 <= COINC_WINDOW]
        stas = sorted({s for _, s in group})
        if len(stas) >= MIN_STATIONS:
            events.append((t0, stas))
            # skip all triggers of this event (and its coda)
            end = t0 + COINC_WINDOW + 10
            while i < len(items) and items[i][0] <= end:
                i += 1
        else:
            i += 1
    return events


def read_window(t_first: int) -> pd.DataFrame:
    a = int((t_first - PRE_S) * 1e9)
    b = int((t_first + POST_S) * 1e9)
    # One query for each channel, in parallel (measured: 0.23 s; one query with name IN (36 tags) took 0.5 s).
    names = [f"{C.NETWORK}.{s}.{c}" for s in C.STATIONS for c in C.CHANNELS]
    t0 = time.time()
    df = neo.query_tags_df(names, lambda name: (
        f"SELECT time, value, hf FROM {C.TABLE} WHERE name = '{name}' AND time >= {a} AND time < {b}"))
    timing.setdefault("window_queries", []).append(round(time.time() - t0, 3))
    df.columns = ["name", "time", "value", "hf"]
    return df


def to_arrays(df: pd.DataFrame, t_start: float) -> dict:
    """name -> (hf array, value array, start offset index). Assumes 100 Hz, no gaps."""
    out = {}
    for name, g in df.groupby("name"):
        g = g.sort_values("time")
        i0 = int(round((g["time"].iloc[0] / 1e9 - t_start) * SR))
        out[name] = (g["hf"].to_numpy(float), g["value"].to_numpy(float), i0)
    return out


CF_DECIM = 5
CF_RATE = SR / CF_DECIM
BP_MIN = 3.0           # minimum stack value (sum over stations, each 0..1.7)
QUARRY_KM = 5.0


def load_quarries() -> list[tuple[float, float, int]]:
    """Known quarries: places with 2 or more USGS blasts in the year before the test day."""
    files = sorted(C.CATALOG_DIR.glob("* USGS Quarry Blasts Past Year.csv"))
    if not files:
        return []
    q = pd.read_csv(files[-1])
    q["cell"] = list(zip((q.latitude * 25).round(), (q.longitude * 25).round()))
    out = []
    for _, g in q.groupby("cell"):
        if len(g) >= 2:
            out.append((float(g.latitude.median()), float(g.longitude.median()), len(g)))
    return out


def process_event(t_first: int, trig_stas: list[str], coords: dict, scale: dict, tt: S.TravelTimes,
                  quarries: list | None = None):
    t_start = t_first - PRE_S
    arr = to_arrays(read_window(t_first), t_start)
    n_total = int((PRE_S + POST_S) * SR)

    def trace(name):
        if name not in arr:
            return None
        hf, raw, i0 = arr[name]
        x = np.zeros(n_total)
        y = np.zeros(n_total)
        n = min(len(hf), n_total - i0)
        if i0 < 0 or n <= 0:
            return None
        x[i0:i0 + n] = hf[:n]
        y[i0:i0 + n] = raw[:n]
        return x, y

    lon0, lat0 = np.mean([coords[s][0] for s in C.STATIONS]), np.mean([coords[s][1] for s in C.STATIONS])
    sta_xy = {s: S.lonlat_to_km(coords[s][0], coords[s][1], lon0, lat0) for s in C.STATIONS}

    # 1. Characteristic functions: P on the vertical, S on the horizontal envelope
    cf_p, cf_s, hz, hn, he = {}, {}, {}, {}, {}
    for s in C.STATIONS:
        z = trace(f"{C.NETWORK}.{s}.HHZ")
        if z is None:
            continue
        hz[s] = z
        cf_p[s] = S.characteristic(z[0], SR, CF_DECIM)
        n_, e_ = trace(f"{C.NETWORK}.{s}.HHN"), trace(f"{C.NETWORK}.{s}.HHE")
        if n_ is not None and e_ is not None:
            hn[s], he[s] = n_, e_
            cf_s[s] = S.characteristic(np.hypot(n_[0], e_[0]), SR, CF_DECIM)

    # 2. Back-projection: coarse grid, then a fine grid around the best node
    bp = S.backproject(cf_p, cf_s, CF_RATE, t_start, coords, tt, lon0, lat0, t_first - 15.0, t_first + 10.0)
    if bp is None or bp[4] < BP_MIN:
        return None
    x, y, z, t0, v, _ = bp
    bp = S.backproject(cf_p, cf_s, CF_RATE, t_start, coords, tt, lon0, lat0, t0 - 1.5, t0 + 1.5,
                       half_km=6.0, step_km=1.0, depths=np.arange(max(1.0, z - 4), z + 4.01, 1.0), center=(x, y))
    x, y, z, t0, v, _ = bp

    # 3. Picks near the predicted arrival times
    picks, p_idx = [], {}
    for s in hz:
        sx, sy = sta_xy[s]
        d = math.hypot(x - sx, y - sy)
        elev = max(coords[s][2], 0) / 1000.0
        tp = t0 + float(tt.p(d, z)) + elev / S.VP[0]
        ts = t0 + float(tt.s(d, z)) + elev / S.VS[0]
        res = S.pick_s(hz[s][0], SR, int(round((tp - t_start) * SR)), half_window=1.0)
        if res and res[1] >= 2.5:
            p_idx[s] = res[0]
            picks.append(S.Pick(s, "P", t_start + res[0] / SR, weight=min(1.0, res[1] / 10.0) + 0.2))
        if s in hn:
            best = None
            i_pred = int(round((ts - t_start) * SR))
            for tr in (hn[s], he[s]):
                r2 = S.pick_s(tr[0], SR, i_pred, half_window=1.0, min_after=p_idx.get(s, 0) + int(0.3 * SR))
                if r2 and (best is None or r2[1] > best[1]):
                    best = r2
            if best and best[1] >= 2.0:
                picks.append(S.Pick(s, "S", t_start + best[0] / SR, weight=0.5 * min(1.0, best[1] / 8.0) + 0.1))
    if sum(p.phase == "P" for p in picks) < 4:
        return None

    # 4. Location with outlier removal
    loc, picks = locate_robust(picks, coords, tt, lon0, lat0)
    if loc is None or loc.rms > MAX_RMS or loc.err_h > MAX_ERR_H or loc.n_p + loc.n_s < 6:
        return None
    ex, ey = S.lonlat_to_km(loc.lon, loc.lat, lon0, lat0)

    # 5. Local magnitude: Wood-Anderson amplitude on the horizontals, P-0.5 s to S+8 s
    mls = []
    for s in hn:
        sx, sy = sta_xy[s]
        d = math.hypot(ex - sx, ey - sy)
        hyp = math.hypot(d, loc.depth)
        a = int((loc.origin + float(tt.p(d, loc.depth)) - 0.5 - t_start) * SR)
        b = int((loc.origin + float(tt.s(d, loc.depth)) + 8.0 - t_start) * SR)
        amps = []
        for c, tr in (("HHN", hn[s]), ("HHE", he[s])):
            name = f"{C.NETWORK}.{s}.{c}"
            if name not in scale or np.count_nonzero(tr[1]) < n_total * 0.9:
                continue
            wa = S.wood_anderson_trace(tr[1] / scale[name], SR)
            amps.append(float(np.max(np.abs(wa[max(a, 0):min(b, n_total)]))))
        if amps and 3.0 < hyp < 150:
            mls.append(S.ml_hutton_boore(max(amps), hyp))
    ml = float(np.median(mls)) if mls else float("nan")

    # 6. Event type: daytime, shallow and near a known quarry -> likely blast
    origin_utc = dt.datetime.fromtimestamp(loc.origin, dt.timezone.utc)
    local = origin_utc.astimezone(LOCAL_TZ)
    daytime = local.weekday() < 6 and 7 <= local.hour < 18
    near_q = None
    for qlat, qlon, qn in quarries or []:
        dq = math.hypot((loc.lat - qlat) * 111.19, (loc.lon - qlon) * 111.19 * math.cos(math.radians(qlat)))
        if dq <= QUARRY_KM and (near_q is None or dq < near_q):
            near_q = dq
    kind = "blast" if (daytime and loc.depth <= 5.0 and near_q is not None) else "earthquake"
    quality = "A" if (loc.n_p >= 6 and loc.rms < 0.25 and loc.err_h < 2) else \
              "B" if (loc.n_p >= 5 and loc.rms < 0.4 and loc.err_h < 5) else "C"
    return {
        "origin": origin_utc.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
        "origin_epoch": loc.origin, "lat": round(loc.lat, 5), "lon": round(loc.lon, 5),
        "depth": round(loc.depth, 2), "ml": round(ml, 2) if not math.isnan(ml) else None,
        "n_ml": len(mls), "rms": round(loc.rms, 3), "err_h": round(loc.err_h, 2),
        "err_z": round(loc.err_z, 2), "gap": round(loc.gap), "n_p": loc.n_p, "n_s": loc.n_s,
        "stack": round(v, 2), "type": kind, "quality": quality,
        "quarry_km": round(near_q, 1) if near_q is not None else None,
        "local_time": local.strftime("%Y-%m-%d %H:%M:%S %Z"),
        "trigger_stations": trig_stas,
        "picks": [{"station": p.station, "phase": p.phase, "time": round(p.time, 3),
                   "residual": loc.residuals.get(f"{p.station}.{p.phase}"), "weight": round(p.weight, 2)}
                  for p in picks],
    }


def remove_duplicates(events: list[dict]) -> list[dict]:
    """Two candidates can find the same event. Keep the solution with more picks."""
    keep = []
    for e in sorted(events, key=lambda e: -(e["n_p"] + e["n_s"])):
        dup = False
        for k in keep:
            dkm = math.hypot((e["lat"] - k["lat"]) * 111.19,
                             (e["lon"] - k["lon"]) * 111.19 * math.cos(math.radians(k["lat"])))
            if abs(e["origin_epoch"] - k["origin_epoch"]) < 4.0 and dkm < 20.0:
                dup = True
                break
        if not dup:
            keep.append(e)
    return sorted(keep, key=lambda e: e["origin_epoch"])


def save_to_neo() -> None:
    """Rebuild EQ_EVENT and EQ_PICK from all detection files (one file for each processed day)."""
    for t in ("EQ_EVENT", "EQ_PICK"):
        try:
            neo.execute(f"DROP TABLE {t}")
        except RuntimeError:
            pass
    neo.execute("CREATE TABLE EQ_EVENT (id VARCHAR(40), origin DATETIME, lat DOUBLE, lon DOUBLE, "
                "depth DOUBLE, ml DOUBLE, rms DOUBLE, err_h DOUBLE, err_z DOUBLE, gap DOUBLE, n_p INTEGER, "
                "n_s INTEGER, type VARCHAR(20), quality VARCHAR(2))")
    neo.execute("CREATE TABLE EQ_PICK (event_id VARCHAR(40), station VARCHAR(20), phase VARCHAR(2), "
                "time DATETIME, residual DOUBLE, weight DOUBLE)")
    events = []
    for f in sorted(C.DETECTION_DIR.glob("* Detections.json")):
        events += json.loads(f.read_text(encoding="utf-8"))["events"]
    ev_rows, pk_rows = [], []
    for e in events:
        ev_rows.append(f"{e['id']},{int(e['origin_epoch'] * 1e9)},{e['lat']},{e['lon']},{e['depth']},"
                       f"{e['ml'] if e['ml'] is not None else ''},{e['rms']},{e['err_h']},{e['err_z']},{e['gap']},"
                       f"{e['n_p']},{e['n_s']},{e['type']},{e['quality']}")
        for p in e["picks"]:
            pk_rows.append(f"{e['id']},{p['station']},{p['phase']},{int(p['time'] * 1e9)},"
                           f"{p['residual'] if p['residual'] is not None else ''},{p['weight']}")
    for table, rows in (("EQ_EVENT", ev_rows), ("EQ_PICK", pk_rows)):
        if rows:
            r = neo._session.post(f"{C.NEO}/db/write/{table}?timeformat=ns", data="\n".join(rows).encode(),
                                  headers={"Content-Type": "text/csv"}, timeout=120)
            j = r.json()
            if not j.get("success"):
                raise RuntimeError(f"{table}: {j}")


def main():
    t_all = time.time()
    coords, scale = load_stations()
    tt = S.build_travel_times()
    quarries = load_quarries()
    energy = coarse_energy(C.STATIONS)
    trigs = {}
    for name, e in energy.items():
        trigs[name.split(".")[1]] = triggers(e)
    timing["triggers_per_station"] = {k: len(v) for k, v in trigs.items()}
    cands = coincidence(trigs)
    timing["candidates"] = len(cands)
    print(f"coarse query {timing['coarse_query_s']} s, {timing['coarse_samples_covered']:,} samples, "
          f"{len(cands)} candidates", flush=True)

    events = []
    for t_first, stas in cands:
        try:
            ev = process_event(t_first, stas, coords, scale, tt, quarries)
        except Exception as ex:  # keep going, report the problem
            print(f"  {dt.datetime.fromtimestamp(t_first, dt.timezone.utc):%H:%M:%S} error: {ex}")
            continue
        if ev is None:
            continue
        ev["id"] = f"MB{ev['origin'][:19].replace('-', '').replace(':', '').replace('T', '')}"
        events.append(ev)
        print(f"  {ev['origin']} {ev['lat']:.3f} {ev['lon']:.3f} {ev['depth']:5.1f} km ML {ev['ml']} "
              f"P{ev['n_p']} S{ev['n_s']} rms {ev['rms']} stack {ev['stack']} {ev['type']} {ev['quality']}", flush=True)
    events = remove_duplicates(events)
    timing["events"] = len(events)
    timing["total_s"] = round(time.time() - t_all, 1)
    timing["window_query_mean_s"] = round(float(np.mean(timing.get("window_queries", [0]))), 3)
    timing.pop("window_queries", None)

    C.DETECTION_DIR.mkdir(parents=True, exist_ok=True)
    flat = pd.DataFrame([{k: v for k, v in e.items() if k not in ("picks", "trigger_stations")} for e in events])
    flat.to_csv(C.DETECTION_DIR / f"{DAY} Detections.csv", index=False)
    (C.DETECTION_DIR / f"{DAY} Detections.json").write_text(
        json.dumps({"day": DAY, "timing": timing, "events": events}, indent=1), encoding="utf-8")
    save_to_neo()
    print(json.dumps(timing, indent=1))


if __name__ == "__main__":
    main()
