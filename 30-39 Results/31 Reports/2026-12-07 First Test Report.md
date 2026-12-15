# First test: one day, 12 stations (Earthquake Locator)

Date of the test: 2026-12-07. Data day: 2026-10-26 (Monday), San Jacinto fault zone near Anza, Southern California.

## Result

The pipeline found 24 of the 33 USGS events in the area. It found 13 of the 14 events of M 1.0 and more.
The median position difference to USGS is 1.1 km. 90 % of the matched events are within 2.2 km.
The two quarry blasts of the day got the label "blast".

## Setup

| Item | Value |
|---|---|
| Stations | 12 stations of network CI: ANG, BOR, CSH, DGR, DNR, IDY, MOR, MTG, PALA, PLM, PMD, RHR |
| Channels | HHZ, HHN, HHE, 100 Hz (36 channels) |
| Data source | SCEDC FDSN dataselect (free, no account). EarthScope returned no data for networks CI and AZ. |
| Download | 420 MB miniSEED, 173 s |
| Database | Machbase Neo 8.7.3, local test server on the office PC |
| Rows | 310,208,413 (one row for each sample: raw counts and a 2–15 Hz filtered value) |
| Ingest | 773 s, 401,000 rows/s (Python client, HTTP CSV append, 6 workers, two 1-second rollups) |
| Database size | 5.4 GB |

## Speed

| Step | Time |
|---|---|
| Rollup query: 1-second energy of 12 vertical channels for 24 h (103 million samples, 1 query) | 5.9 s in the pipeline, 1.1 s in the app (1-minute peaks) |
| Read one event window: 60 s × 36 channels (216,000 samples) | 0.7 s (mean) |
| App: read the waveforms of one event (33,600 samples) | 0.26 s |
| Full detection and location of the day (165 candidates) | 236 s |

## Accuracy (matched events, compared with USGS)

| Measure | Value |
|---|---|
| Found, M ≥ 1.0 | 13 / 14 |
| Found, M 0.5 to 1.0 | 3 / 5 |
| Found, M < 0.5 | 8 / 14 |
| Position difference, median | 1.06 km |
| Position difference, 90th percentile | 2.17 km |
| Depth difference, median of absolute value | 1.7 km (quality A events: 0.6 km) |
| Origin time difference, median of absolute value | 0.17 s |
| ML difference (ours − USGS), median | +0.24 |

Quality grades: A = 14 events, B = 8, C = 11. A: 6 or more P picks, residual < 0.25 s, position error < 2 km.

## Events that USGS does not have in the area

The pipeline located 33 events. 24 match USGS events in the test area. 9 do not match:
- 5 match USGS events just outside the test area (Loma Linda, Ocotillo Wells, Fontana, Julian, Home Gardens).
  The Home Gardens event is a USGS quarry blast. The pipeline labeled it "blast".
- 4 are not in the USGS catalog (07:08:42, 10:50:10, 11:11:30, 12:22:29 UTC, ML 0.1 to 0.5).
  They can be real micro-earthquakes or false detections. Nobody checked them yet.

## Missed USGS events

9 events: 7 are smaller than M 0.7. Two are larger: 03:11:55 (M 1.01, 5.8 km deep) and 13:41:18 (M 0.63).
At 03:11:55 only 3 stations triggered, and the later steps rejected the candidate. The nearest station (DNR) had a small signal.
Two events are deeper than 17 km (02:08:56, 04:26:36).

## Method (as tested)

1. Ingest: each sample is one row (tag `CI.STA.CHA`). The ingest also writes a causal 2–15 Hz band-pass value (`hf`).
2. Coarse detection: one rollup query gives the 1-second energy of `hf` for each vertical channel.
   STA/LTA (2 s / 30 s, ratio 6) gives triggers. Triggers at 3 or more stations in 12 s make a candidate.
3. Back-projection: the script stacks the STA/LTA functions of all stations (P on the vertical, S on the horizontals)
   over a grid of trial positions and origin times.
4. Picks: AIC picker within ±1 s of the predicted P and S times.
5. Location: grid search (L1) and least squares, 1-D Southern California model (Hadley and Kanamori),
   station elevation correction. The script removes picks with residuals > 0.5 s (P) or > 0.8 s (S).
6. ML: Wood-Anderson amplitude on the horizontals, Hutton and Boore (1987) distance correction, no station corrections.
7. Blast label: local daytime (07:00–18:00, Monday to Saturday), depth ≤ 5 km, and within 5 km of a known quarry.
   Known quarries: places with 2 or more USGS blasts in the year before the test day (17 places).

## Problems found and fixed during the test

- The first P picker took noise triggers before the real onset. Some solutions had origin times days off.
  The back-projection step fixed this.
- Raw counts are not good for detection: the microseism hides small events in a 1-second energy value.
  The filtered column `hf` and its rollup fixed this.
- The first ML was 0.9 too high (filter transient at the window start). The Wood-Anderson filter now works on
  velocity with a taper and a 0.7 Hz high-pass.
- Machbase Neo 8.7.3 has HTTP token auth on by default. The token from the key API did not work. The local test
  server runs with token auth off and listens on 127.0.0.1 only.
- On Windows, a stopped Neo server leaves socket files that block a new start. `start-neo.ps1` uses new socket names.

## Limits

- One day, one area. The thresholds are tuned on this day. A second day is necessary to check them.
- Depth of shallow events is not accurate (the Pala blast: 4.0 km, USGS −0.4 km).
- Ingest speed (401,000 rows/s) is limited by the Python HTTP client. This is not the Machbase limit.
- The app shows only USGS events in the test area. The 5 events outside the area have no USGS ring.

## Recommended next steps

1. Run a second day (and then a week) with the same settings to check the thresholds.
2. Measure the ingest speed with a faster client (Go or the Neo import tool) for the showcase number.
3. Add the USGS events around the test area to the app.
4. Check the 4 events that USGS does not have (look at the waveforms in the app).
