# How the Earthquake Locator works (Machbase Showcase #10)

Date: 2026-12-07. Test data: 2026-10-26, 12 stations near Anza, Southern California.

## Main point: from the received signal to a position

Important: the position comes from arrival times, not from frequencies. The frequency filter makes the wave arrivals visible. The arrival times give the distances. The program does not measure a frequency to find the position.

### Step 1. Receive and parse the signal

- Each station delivers miniSEED. This is a binary format of small records. Each record has a header (network, station, channel, start time, sample rate) and compressed integer samples.
- obspy decodes the records into one array of numbers ("counts") for each channel. It removes overlaps. A gap divides the trace into separate segments.
- Each sample becomes one row in Machbase Neo: name (`CI.CSH.HHZ`), time (start time + sample number × 10 ms), raw counts, filtered value.
- The station list (text with `|` separators) gives the position, the elevation and the counts-to-m/s factor of each station.

### Step 2. Separate the frequencies

The ground moves all the time. The recorded signal is a mix of frequencies:

| Frequency band | Main source | What the program does |
|---|---|---|
| Below about 1 Hz | Ocean waves (microseism). Always present, often the largest signal | Removes it |
| 2–15 Hz | Small local earthquakes and blasts | Keeps it |
| Above 15 Hz | Other noise | Removes it |

- The filter is a 4th-order Butterworth band-pass, 2–15 Hz.
- The filter is causal: each output value uses only earlier samples. So the same filter also works on a live stream.
- The ingest stores the result as a second column (`hf`). On the test day, small events were clear in `hf` and hidden in the raw counts.

### Step 3. Find "something happened"

- A Neo rollup gives the energy of `hf` for each second, for 24 hours, in one query.
- STA/LTA compares the last 2 s with the 30 s before. A jump above 6 times is a trigger.
- Triggers at 3 or more stations within 12 s make a candidate event.

### Step 4. Classify the waves: P or S

Two physical facts tell the waves apart:
- Direction of motion. The rock gets faster with depth, so the waves come up to the surface almost vertically.
  - The P wave pushes and pulls along its path. At the surface this is mostly up-down motion. It is clear on the vertical channel (Z).
  - The S wave shakes across its path. At the surface this is mostly sideways motion. It is clear on the horizontal channels (N, E).
- Speed. The S wave is 1.73 times slower than the P wave. It always arrives later, and the S−P gap grows with distance.

The program uses both facts:
1. Back-projection gives a first source position and origin time. All stations are used together.
2. From that, the velocity model predicts the P time and the S time at each station.
3. The program looks for P only on Z and only within ±1 s of the predicted P time.
4. It looks for S only on N and E, within ±1 s of the predicted S time, and at least 0.3 s after the P pick.
5. The AIC picker finds the exact onset in that window, at the resolution of one sample (0.01 s).
6. A weak pick (low signal-to-noise ratio) is not used.

### Step 5. Turn times into a position (the "triangulation")

- A wave needs more time to reach a far station. The S−P gap is a direct measure of distance: about 8 km for each second of S−P in this area.
- The program does not draw circles. It fits all arrival times at the same time. It finds the source point (east, north, depth) and the origin time that make the predicted times agree best with the measured times.
- First a grid search tests many points. Then Geiger's least-squares method makes the result exact. Bad picks are removed, and the program locates again.
- Details are in section 4.6.

#### Worked example: event of 2026-10-26 22:35:01 UTC

Times are seconds after the origin time. Distance is from the source (18.9 km deep) to the station.

| Station | Distance (km) | P (s) | S (s) | S−P (s) |
|---|---|---|---|---|
| IDY | 20.8 | | 6.45 | |
| CSH | 24.5 | 4.24 | 7.29 | 3.05 |
| DNR | 25.5 | 4.71 | | |
| ANG | 27.5 | 4.74 | 8.02 | 3.28 |
| DGR | 30.1 | 5.05 | 8.66 | 3.61 |
| PMD | 40.2 | 6.52 | 11.20 | 4.68 |
| PLM | 41.8 | 7.06 | 12.21 | 5.15 |
| PALA | 45.0 | 7.63 | 13.30 | 5.67 |
| MTG | 57.4 | 9.54 | 16.26 | 6.72 |
| BOR | 58.6 | 9.66 | 16.41 | 6.75 |
| RHR | 60.9 | 9.59 | 16.69 | 7.10 |

- The S−P gap grows from 3.05 s (24.5 km) to 7.10 s (60.9 km). That is about 8 to 8.6 km for each second.
- Some stations have only one pick. The other pick was too weak or was removed as an outlier.
- 20 picks (10 P, 10 S) for 4 unknowns. Residual rms 0.17 s. Horizontal error 0.71 km. Quality A.
- Our result: 33.6779 N, 116.7590 W, depth 18.9 km, ML 1.98.
- USGS: 33.6732 N, 116.7665 W, depth 18.6 km, M 1.66.
- Difference: 0.87 km horizontal, 0.3 km depth, 0.15 s origin time.

### Step 6. Classify the event

- Earthquake or blast: "blast" if local daytime (Monday to Saturday, 07:00–18:00), depth 5 km or less, and within 5 km of a known quarry. All 3 conditions must be true.
- The program does not use the frequency content to tell blasts from earthquakes yet.
- Quality A, B or C from the number of P picks, the residual and the position error (section 4.6).

### Step 7. Size: the magnitude

- The program converts the horizontal signal to ground velocity (m/s) and simulates the Wood-Anderson seismograph of the original Richter scale.
- The peak amplitude and the distance give ML (Hutton and Boore 1987). The event ML is the median of all stations.

## Short answer: how the app finds the position

The app does not use classic "3-circle" triangulation. It uses travel-time inversion, the standard method of seismic networks (Geiger's method, 1912).

1. Each station records when the P wave and the S wave arrive.
2. A velocity model of the Earth gives the travel time from any trial point to each station.
3. The program finds the point (x, y, depth) and the origin time that make the predicted arrival times agree best with the measured arrival times.

There are 4 unknowns: east, north, depth and origin time. With 12 stations and 2 phases, there are up to 24 measurements. More measurements than unknowns give a least-squares solution and an error estimate.

Classic triangulation is a simple form of the same physics. The S−P time at one station gives the distance (about 8 km for each second of S−P). Three distance circles cross at the epicenter. That method gives no depth, no origin time and no error estimate. It also fails when one pick is wrong. Our method uses all picks at the same time and removes bad picks.

## 1. The data

### The waveform

- A seismometer measures ground velocity in 3 directions: Z (up-down), N (north-south) and E (east-west).
- The channel names are HHZ, HHN and HHE. "HH" means a broadband sensor at 100 samples per second.
- The raw value is in "counts" (the digitizer number). The station metadata gives the factor from counts to m/s.
- An earthquake sends two main waves:
  - The P wave (compression) is faster, about 5.5–6.7 km/s in the crust. It arrives first and is clear on Z.
  - The S wave (shear) is slower, about 3.2–3.9 km/s. It arrives later and is larger on N and E.
- The time between P and S grows with distance. A far station sees a later P and a larger S−P gap.

### The stations and their positions

- 12 stations of the Southern California Seismic Network (network CI): ANG, BOR, CSH, DGR, DNR, IDY, MOR, MTG, PALA, PLM, PMD, RHR.
- The network operator surveys each station. The SCEDC station service gives latitude, longitude, elevation and the counts-to-m/s factor. `download.py` saves this list.
- For the math, the program converts latitude and longitude to kilometres on a flat map. The centre is the mean position of the 12 stations:
  - x (east, km) = Δlongitude × 111.19 × cos(centre latitude)
  - y (north, km) = Δlatitude × 111.19
- Elevation correction: the velocity model starts at sea level. A station on a hill is higher, so the wave needs more time. The program adds elevation ÷ top-layer velocity to each predicted time.
- In the app, the stations are triangles on the map (table `EQ_STATION`).

### Download

- Waveforms: SCEDC FDSN web service, free, no account. 36 channels for one day, 420 MB miniSEED, 173 s.
- Truth for comparison: USGS earthquake catalog. Also the USGS list of quarry blasts for the past year.

## 2. Storage in Machbase Neo

- Table `SEISMIC` is a TAG table. Each sample is one row: `name` (for example `CI.ANG.HHZ`), `time` (ns), `value` (raw counts), `hf` (filtered value).
- `hf` is the signal after a 2–15 Hz band-pass filter. The filter removes the ocean microseism (about 0.1–0.3 Hz) and very high noise. Small earthquakes are clear in `hf`.
- Two rollups summarize `value` and `hf` per second. Neo keeps them up to date during the ingest.
- Ingest: 310,208,413 rows in 773 s = 401,000 rows/s. That is about 112 times faster than real time (one day in 13 minutes). Python client, HTTP CSV append, 6 workers. The client limits the speed, not Neo.
- Database size: 5.4 GB.

## 3. Detection: find the candidate events

1. One rollup query reads the 1-second energy of `hf` for the 12 vertical channels for 24 hours:
   `SELECT name, ROLLUP('sec', 1, time) t, SUMSQ(hf), SUM(hf), COUNT(hf) ... GROUP BY name, t`
   This covers 103 million samples in one query (5.9 s in the pipeline).
2. Energy per second = SUMSQ/n − (SUM/n)² (the variance of the signal in that second).
3. STA/LTA on each station: short-term average (2 s) ÷ long-term average (30 s). A ratio above 6 is a trigger. A sudden event gives a large ratio. Slow noise changes do not.
4. Coincidence: triggers at 3 or more stations within 12 s make one candidate event. The day gave 165 candidates.

## 4. Location: one candidate at a time

### 4.1 Read the samples

The program reads 60 s of samples (20 s before the first trigger, 40 s after) for all 36 channels. That is 216,000 samples in about 0.7 s.

### 4.2 Characteristic functions

- For each trace, the program computes a fine STA/LTA (0.3 s / 3 s) at 100 Hz.
- It subtracts 1, caps the value at 12, and scales it to 0–1. Then it keeps the maximum of each 5 samples (20 values per second).
- P function: from the vertical trace Z.
- S function: from the horizontal envelope √(N² + E²).
- The function is high where a new wave arrives.

### 4.3 Back-projection (first estimate)

The program tests many trial sources:

1. For each trial point (x, y, depth) and each trial origin time, it computes the predicted P and S arrival times at all stations.
2. It reads the P and S functions at those times and adds them: sum of P + 0.7 × sum of S.
3. The trial point with the largest sum is the first estimate. At the true source, all stations "light up" at the predicted times, so the sum is high.

- Coarse grid: ±64 km in 4 km steps, depths 3, 7, 11, 15 and 19 km, origin times from 15 s before to 10 s after the first trigger.
- Fine grid: ±6 km in 1 km steps around the best point, depth ±4 km, origin time ±1.5 s.
- If the best sum is below 3.0, the candidate is rejected (noise).

Why this step: the first version picked P from each trace alone. Noise before the real onset gave wrong picks. Some solutions had origin times days off. Back-projection uses all stations together, so one noisy station cannot move the solution far.

### 4.4 Picks: exact arrival times

- The back-projection result gives a predicted P and S time at each station.
- The AIC picker (Akaike Information Criterion, Maeda 1985) looks in a window of ±1 s around the predicted time.
- AIC divides the window into two parts: "before" (noise) and "after" (signal). It finds the split point where the two parts have the most different statistics. That point is the onset.
- P: picked on Z. It is kept if the signal-to-noise ratio is 2.5 or more.
- S: picked on N and on E. The program keeps the better one if its signal-to-noise ratio is 2.0 or more. The S pick must be at least 0.3 s after the P pick.
- Each pick gets a weight. A clear pick gets a larger weight. S picks get about half the weight of P picks.
- The event needs at least 4 P picks.

### 4.5 The velocity model and the travel times

- Model: Hadley and Kanamori (1977), the standard 1-D model for Southern California.

  | Layer top (km) | P velocity (km/s) | S velocity (km/s) |
  |---|---|---|
  | 0 | 5.5 | 3.18 |
  | 5.5 | 6.3 | 3.64 |
  | 16 | 6.7 | 3.87 |
  | 32 (Moho) | 7.8 | 4.51 |

  S velocity = P velocity ÷ 1.73.
- For each source depth and distance, the program computes the first arrival:
  - Direct wave: the ray goes up from the source and bends at each layer boundary (Snell's law).
  - Head waves: the ray goes down to a faster layer, travels along its top, and comes back up. At large distances a head wave arrives before the direct wave.
  - The first arrival is the earliest of these.
- The program computes this once into a table: distance 0–200 km in 0.5 km steps, depth 0–30 km in 0.25 km steps. Later it interpolates in the table. This makes the location fast.

### 4.6 The location (the "triangulation")

Step 1, grid search:
- The program tests a grid of points: ±80 km in 2 km steps, depth 0–25 km in 2 km steps.
- At each point it computes residual = observed time − predicted travel time for each pick.
- The origin time is the median of these values.
- The misfit is the weighted sum of |residual − origin time| (L1 norm). L1 is less sensitive to one bad pick than the squared misfit.
- The best point gets a second grid: ±3 km in 0.25 km steps.

Step 2, Geiger's method (least squares):
- Near the best point, the travel time changes almost linearly with a small move in x, y or depth.
- The program computes these derivatives (finite differences, ±0.05 km).
- It solves a weighted least-squares problem for the small corrections (dx, dy, dz, dt) and applies them. It repeats up to 6 times.
- A step is limited to 2 km and 1 s, so the solution cannot jump far.
- If the result is worse than the grid solution (L1 more than 5 % larger), the program keeps the grid solution.

Step 3, outlier removal:
- The program finds the pick with the largest residual.
- If it is more than 0.5 s (P) or 0.8 s (S), the program removes that pick and locates again.
- It stops when all residuals are small, or when fewer than 4 P picks remain (then the event is rejected).

Step 4, error estimate:
- Covariance = σ² × (GᵀWG)⁻¹. G is the derivative matrix, W the weights, σ comes from the rms residual.
- Horizontal error = 1-sigma major semi-axis of the error ellipse. Depth error = 1-sigma.
- Azimuthal gap = the largest angle around the event with no station. A small gap means stations on all sides, so a better position.

Rejection: rms > 0.5 s, horizontal error > 15 km, or fewer than 6 picks in total.

Quality grade:
- A: 6 or more P picks, rms < 0.25 s, horizontal error < 2 km.
- B: 5 or more P picks, rms < 0.4 s, horizontal error < 5 km.
- C: all other accepted events.

### 4.7 Magnitude (ML)

1. The program converts the horizontal traces from counts to m/s with the station factor.
2. It simulates a Wood-Anderson seismograph (the instrument of the original Richter scale). Result: amplitude in mm.
3. It takes the peak amplitude between 0.5 s before P and 8 s after S.
4. ML = log10(A) + 1.11 × log10(r/100) + 0.00189 × (r − 100) + 3.0 (Hutton and Boore 1987, Southern California). r = distance from the source to the station in km.
5. The event ML is the median over the stations.

### 4.8 Earthquake or blast

The label is "blast" if all 3 conditions are true:
- Local daytime: Monday to Saturday, 07:00–18:00 Pacific time.
- Depth 5 km or less.
- Within 5 km of a known quarry. Known quarries are places with 2 or more USGS blasts in the past year (17 places).

### 4.9 Clean-up and storage

- Two solutions less than 4 s and 20 km apart are the same event. The program keeps the one with more picks.
- Results go to Neo tables `EQ_EVENT` (one row per event) and `EQ_PICK` (one row per pick, with its residual).
- The full day (165 candidates) takes 236 s. That is about 366 times faster than real time.

## 5. Comparison with USGS

- `compare.py` matches each event with a USGS event when the origin times differ by 3 s or less.
- It computes the position difference, depth difference, time difference and magnitude difference.
- `load_meta.py` writes the stations and the USGS events into Neo (`EQ_STATION`, `USGS_EVENT`) for the app.

## 6. The app

A single HTML page. The browser reads all data directly from Machbase Neo with SQL over HTTP (`/db/query`). There is no other back end. URL on the office PC: http://127.0.0.1:5654/public/earthquake/

### Header
- Day selector.
- "USGS position" switch. It shows or hides all official USGS data (rings, lines, list columns, comparison box). The app saves the choice. The USGS data is a learning aid at the start. The showcase must stand on its own detections.
- Stats: samples stored, events located, time of the 24-hour energy query.

### Map
- Base map: Esri hillshade with light place labels.
- Each event is a circle. Colour = depth (amber shallow, red middle, dark plum deep). Size = magnitude.
- Blasts are stars. Stations are triangles.
- With the switch on: blue USGS rings and a dashed line from our position to the USGS position. The line length is the position error.

### Event list and detail panel
- Time, ML, depth, quality, type. With the switch on: USGS magnitude and offset.
- Detail: origin time, position, depth, errors, picks, rms, gap.

### Waveform panel (record section)
- One row for each station, sorted by distance from the event (nearest at the top).
- Time axis: 2 s before the origin time to 26 s after.
- Component buttons: Z, N, E. Use Z to see P, use N or E to see S.
- The trace is the `hf` column (2–15 Hz). Each row is scaled to its own peak, so far stations are also visible.
- Green tick = P pick. Magenta tick = S pick.
- Because the rows are sorted by distance, the P ticks and the S ticks form two lines that slope to the right. The gap between them grows with distance. This shows the location result directly on the raw data.
- One SQL query reads all rows (about 33,600 samples in about 0.26 s). The panel shows the sample count and the query time.

### Network energy, 24 h
- One row for each station (north at the top), 24 hours from left to right.
- One query: `ROLLUP('min', 1, time)` with MAX, MIN and COUNT of `hf` for each station. It reads 103 million samples in about 1.1 s.
- Height = minute peak on a log scale (0 at the daily median, full height at about 160 times the median).
- Vertical lines mark the events. Click near a line to open that event.

## 7. Results of the first test (2026-10-26)

| Measure | Value |
|---|---|
| USGS events found | 24 of 33 (13 of 14 at M 1.0 and more) |
| Position difference, median | 1.06 km |
| Position difference, 90 % | 2.17 km |
| Depth difference, median | 1.7 km (quality A: 0.6 km) |
| Origin time difference, median | 0.17 s |
| ML difference (ours − USGS) | +0.24 |
| Blasts | Both quarry blasts of the day got the label "blast" |

- 9 of our events are not USGS events in the test area. 5 are USGS events just outside the area. 4 are not in the USGS catalog (real micro-earthquakes or false detections; nobody checked them yet).
- 9 USGS events were missed. 7 are smaller than M 0.7.

## 8. Problems during the build and the fixes

| Problem | Fix |
|---|---|
| EarthScope returned no data for networks CI and AZ | Waveforms from SCEDC |
| Neo 8.7.3 has HTTP token auth on. Our token was rejected | The local test server runs with token auth off, on 127.0.0.1 only |
| On Windows, a stopped Neo leaves socket files that block a new start | The start script uses new socket names each time |
| Raw counts: the ocean microseism hides small events | Second column `hf` (2–15 Hz) and its 1-second rollup |
| The first P picker took noise before the real onset. Some origin times were days off | Back-projection first, then picks near the predicted times |
| The least-squares step could diverge | Times relative to the first pick, limited steps, fall back to the grid solution |
| ML was 0.9 too high (filter transient at the window start) | Wood-Anderson filter on velocity with a taper and a 0.7 Hz high-pass. Now +0.24 |
| A quarry blast at Pala got the label "earthquake" | Known-quarry rule |
| The same event was found twice | Duplicate removal (4 s, 20 km) |
| Rows from a wrong date stayed in the event tables | The script drops and creates the tables again |
| The CARTO map tiles showed "API key required" | Esri tiles |

## 9. Limits

- The settings are tuned on one day only. A second day and a week are necessary to check them.
- Depth of shallow events is not accurate (the Pala blast: 4.0 km, USGS −0.4 km).
- The ingest speed is limited by the Python client.
- A "live replay" mode (stream the archive as if it is live) is not built yet. The test ingests the full day at once.
- The app shows USGS rings only for USGS events inside the test area.
- The app runs on the office PC only (local Neo server).
