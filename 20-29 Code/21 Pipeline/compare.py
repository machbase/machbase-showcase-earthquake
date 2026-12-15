"""Compare the detections with the USGS catalog.

Match rule: origin times within 3 s. Unmatched detections are checked against a wider
USGS query (all Southern California) before they count as false detections.
Usage: python compare.py [DAY]
"""
import io
import json
import math
import sys

import numpy as np
import pandas as pd
import requests

import config as C

DAY = sys.argv[1] if len(sys.argv) > 1 else C.DAY
MAX_DT = 3.0


def km(lat1, lon1, lat2, lon2):
    dy = (lat2 - lat1) * 111.19
    dx = (lon2 - lon1) * 111.19 * math.cos(math.radians((lat1 + lat2) / 2))
    return math.hypot(dx, dy)


def wide_usgs() -> pd.DataFrame:
    import datetime as dt
    d1 = (dt.date.fromisoformat(DAY) + dt.timedelta(days=1)).isoformat()
    p = dict(format="csv", starttime=f"{DAY}T00:00:00", endtime=f"{d1}T00:00:00",
             minlatitude=31.5, maxlatitude=37.5, minlongitude=-121.5, maxlongitude=-113.5)
    r = requests.get(C.USGS_EVENT, params=p, timeout=120)
    return pd.read_csv(io.StringIO(r.text))


def main():
    usgs = pd.read_csv(C.CATALOG_DIR / f"{DAY} USGS Catalog.csv")
    det = pd.read_csv(C.DETECTION_DIR / f"{DAY} Detections.csv")
    usgs["t"] = usgs["time"].map(lambda x: pd.Timestamp(x).timestamp())
    det["t"] = det["origin"].map(lambda x: pd.Timestamp(x).timestamp())

    rows, used = [], set()
    for _, u in usgs.iterrows():
        dts = (det["t"] - u["t"]).abs()
        j = dts.idxmin() if len(det) else None
        if j is not None and dts[j] <= MAX_DT and j not in used:
            used.add(j)
            d = det.loc[j]
            rows.append({"usgs_id": u["id"], "usgs_time": u["time"], "usgs_mag": u["mag"], "usgs_type": u["type"],
                         "usgs_lat": u["latitude"], "usgs_lon": u["longitude"], "usgs_depth": u["depth"],
                         "det_id": d["id"], "det_ml": d["ml"], "det_type": d["type"], "det_lat": d["lat"],
                         "det_lon": d["lon"], "det_depth": d["depth"], "quality": d["quality"],
                         "dt_s": round(d["t"] - u["t"], 2),
                         "dh_km": round(km(u["latitude"], u["longitude"], d["lat"], d["lon"]), 2),
                         "dz_km": round(d["depth"] - u["depth"], 2),
                         "dml": round(d["ml"] - u["mag"], 2) if pd.notna(d["ml"]) else None})
        else:
            rows.append({"usgs_id": u["id"], "usgs_time": u["time"], "usgs_mag": u["mag"], "usgs_type": u["type"],
                         "usgs_lat": u["latitude"], "usgs_lon": u["longitude"], "usgs_depth": u["depth"],
                         "det_id": None})
    m = pd.DataFrame(rows)

    # unmatched detections: look in the wider USGS catalog
    wide = wide_usgs()
    wide["t"] = wide["time"].map(lambda x: pd.Timestamp(x).timestamp())
    extra = []
    for j, d in det.iterrows():
        if j in used:
            continue
        dts = (wide["t"] - d["t"]).abs()
        k = dts.idxmin() if len(wide) else None
        hit = wide.loc[k] if k is not None and dts[k] <= 5.0 else None
        extra.append({"det_id": d["id"], "origin": d["origin"], "lat": d["lat"], "lon": d["lon"],
                      "depth": d["depth"], "ml": d["ml"], "quality": d["quality"], "type": d["type"],
                      "usgs_wide_match": None if hit is None else
                      f"{hit['id']} M{hit['mag']} {hit['place']} ({km(hit['latitude'], hit['longitude'], d['lat'], d['lon']):.0f} km away)"})
    ex = pd.DataFrame(extra)

    hit = m[m["det_id"].notna()]
    bins = [("M < 0.5", -9, 0.5), ("M 0.5 to 1.0", 0.5, 1.0), ("M >= 1.0", 1.0, 9)]
    by_mag = {k: f"{int(((hit['usgs_mag'] >= a) & (hit['usgs_mag'] < b)).sum())}/"
              f"{int(((m['usgs_mag'] >= a) & (m['usgs_mag'] < b)).sum())}" for k, a, b in bins}
    summary = {
        "day": DAY,
        "usgs_events": len(m), "matched": len(hit), "detections": len(det),
        "detected_by_magnitude": by_mag,
        "unmatched_detections": len(ex),
        "unmatched_with_usgs_event_outside_area": int(ex["usgs_wide_match"].notna().sum()) if len(ex) else 0,
        "horizontal_error_km": {"median": round(float(hit["dh_km"].median()), 2) if len(hit) else None,
                                "p90": round(float(hit["dh_km"].quantile(0.9)), 2) if len(hit) else None},
        "depth_error_km": {"median_abs": round(float(hit["dz_km"].abs().median()), 2) if len(hit) else None,
                           "median_signed": round(float(hit["dz_km"].median()), 2) if len(hit) else None},
        "origin_time_error_s": {"median_abs": round(float(hit["dt_s"].abs().median()), 2) if len(hit) else None},
        "ml_difference": {"median": round(float(hit["dml"].median()), 2) if hit["dml"].notna().any() else None},
        "blast_check": hit[(hit["usgs_type"] != "earthquake") | (hit["det_type"] != "earthquake")][
            ["usgs_time", "usgs_type", "det_type"]].to_dict("records"),
    }
    m.to_csv(C.DETECTION_DIR / f"{DAY} USGS Comparison.csv", index=False)
    ex.to_csv(C.DETECTION_DIR / f"{DAY} Unmatched Detections.csv", index=False)
    (C.REPORT_DIR / f"{DAY} Comparison Summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(json.dumps(summary, indent=2))
    print(m[["usgs_time", "usgs_mag", "usgs_type", "det_ml", "det_type", "quality", "dt_s", "dh_km", "dz_km"]]
          .to_string(index=False))
    if len(ex):
        print(ex.to_string(index=False))


if __name__ == "__main__":
    main()
