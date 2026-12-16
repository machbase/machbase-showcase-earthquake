# Earthquake Locator (Machbase Showcase #10)

This app replays public seismic waveforms into Machbase Neo, finds seismic events, and locates them on a map.
The official USGS position can be shown next to each event for comparison (toggle "USGS position").

First test (2026-10-26, 12 stations, 310 million rows): 24 of 33 USGS events found (13 of 14 at M 1.0 and more),
median position difference 1.1 km. See `30-39 Results/31 Reports/2026-12-07 First Test Report.md`.

## Prerequisites

- Windows
- [uv](https://docs.astral.sh/uv/)
- [Machbase Neo 8.7.3 for Windows](https://github.com/machbase/neo-server/releases/tag/v8.7.3)
- About 7 GB of free disk space and 6 GB of free memory

## Run

### 1. Install the Python packages (one time)

```powershell
uv venv .venv --python 3.14
uv pip install --python .venv\Scripts\python.exe obspy numpy scipy pandas requests
```

### 2. Set up Machbase Neo (one time)

1. Download `machbase-neo-v8.7.3-windows-amd64.zip` from the [release page](https://github.com/machbase/neo-server/releases/tag/v8.7.3).
2. Extract it in your Downloads folder. The server is then at
   `Downloads\machbase-neo-v8.7.3-windows-amd64\machbase-neo-v8.7.3-windows-amd64\machbase-neo.exe`.

If you extract it to a different folder, add `-Neo "<folder>\machbase-neo.exe"` to the command in step 3.
Neo keeps the data in `%USERPROFILE%\Documents\GitHub\machbase-earthquake-db`. To use a different folder, add `-Data "<folder>"`.

### 3. Start the Neo server

Open a PowerShell window in the repository folder and run:

```powershell
& ".\20-29 Code\21 Pipeline\start-neo.ps1"
```

Keep this window open. The Python steps do not start Neo. They connect to it at http://127.0.0.1:5654.
If Neo is not running, the steps stop with a message.
To check the server, open http://127.0.0.1:5654 in a browser. The Neo web UI opens.

If PowerShell blocks the script, use `powershell -ExecutionPolicy Bypass -File ".\20-29 Code\21 Pipeline\start-neo.ps1"`.

### 4. Add the data to Neo

Open a second PowerShell window in the repository folder and run:

```powershell
cd ".\20-29 Code\21 Pipeline"
..\..\.venv\Scripts\python.exe download.py
..\..\.venv\Scripts\python.exe ingest.py --reset
```

- `download.py` downloads one day of waveforms (36 files, about 390 MB), the station list and the USGS catalog into `10-19 Data`.
- `ingest.py --reset` creates the tag table `SEISMIC` with two 1-second rollups and writes 310 million rows into it.
  This took 13 minutes in the first test. `--reset` deletes the old `SEISMIC` table first.

### 5. Find and locate the events

In the same window, run:

```powershell
..\..\.venv\Scripts\python.exe detect.py
..\..\.venv\Scripts\python.exe compare.py
..\..\.venv\Scripts\python.exe load_meta.py
```

- `detect.py` writes the events and the P and S picks into the tables `EQ_EVENT` and `EQ_PICK`.
- `compare.py` compares the events with the USGS catalog.
- `load_meta.py` writes the stations and the USGS catalog into Neo for the app.

### 6. Open the app

Open http://127.0.0.1:5654/public/earthquake/.

### 7. Stop Neo

Press Ctrl+C in the Neo window. The data stays in the data folder.
Next time, do step 3 (start Neo) and step 6 (open the app) only.

The test server listens on 127.0.0.1 only and has HTTP token auth off. Do not use these settings on a shared server.

## Data

- Waveforms: Southern California Seismic Network (network CI), from the SCEDC FDSN web services. Free, no account.
  EarthScope returned no data for CI and AZ on the test day, so the pipeline uses SCEDC.
- Truth: USGS earthquake catalog (ComCat).
- Please cite the data: Southern California Seismic Network (doi:10.7914/SN/CI) and SCEDC (doi:10.7909/C3WD3xH1).

## Method

1. `download.py` downloads one day of 100 Hz waveforms (3 channels for each station), station metadata and the USGS catalog.
2. `ingest.py` writes every sample into the Machbase Neo tag table `SEISMIC` (tag = `network.station.channel`).
   Each row has the raw counts (`value`) and a 2–15 Hz band-pass signal (`hf`). Two 1-second rollups summarize both columns.
3. `detect.py`:
   1. One rollup query for each vertical channel reads the 1-second energy for 24 hours. The queries run in parallel.
   2. STA/LTA triggers at 3 or more stations in 12 s make a candidate event.
   3. For each candidate, the script reads 60 s of samples, picks P (vertical) and S (horizontal) arrivals,
      and locates the event with a grid search and a least-squares step (1-D Southern California velocity model).
   4. The script estimates ML and labels shallow daytime events as likely blasts.
   5. The results go into the tables `EQ_EVENT` and `EQ_PICK`.
4. `compare.py` matches the events with the USGS catalog (origin time within 3 s).
5. `load_meta.py` writes the stations and the USGS catalog into Neo for the app.
