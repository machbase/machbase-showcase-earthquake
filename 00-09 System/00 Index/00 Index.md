# Index: Earthquake Locator (Machbase Showcase #10)

| Number | Folder | Content |
|---|---|---|
| 00 | `00-09 System/00 Index` | This index |
| 11 | `10-19 Data/11 Waveforms` | Downloaded miniSEED files (`YYYY-MM-DD NET.STA.CHA.mseed`). Not in git. |
| 12 | `10-19 Data/12 Stations` | Station metadata (FDSN text format) |
| 13 | `10-19 Data/13 USGS Catalog` | USGS catalog for each test day (CSV) |
| 21 | `20-29 Code/21 Pipeline` | Python pipeline: download, ingest, detect, compare, load_meta. `start-neo.ps1` starts the test server. |
| 22 | `20-29 Code/22 App` | Web app, served by Machbase Neo at `/public/earthquake/`. `capture-screenshots.mjs` makes clean app screenshots with the local Chrome. |
| 23 | `20-29 Code/23 Demo Video` | `record.mjs` records the showcase body: Puppeteer operates the app in Chrome, OBS records the window through the OBS WebSocket. |
| 24 | `20-29 Code/24 DB Benchmark` | Comparison of Machbase Neo and PostgreSQL on the same seismic data: load, disk size, query times. |
| 31 | `30-39 Results/31 Reports` | Test reports, ingest runs, comparison summaries |
| 32 | `30-39 Results/32 Detections` | Located events and the USGS comparison (CSV, JSON) |
| 33 | `30-39 Results/33 Screenshots` | App screenshots for videos (PNG). Copies for the video PC: Google Drive `My Drive/00-09 System/01 Inbox` |
| 34 | `30-39 Results/34 Videos` | Demo videos recorded with `record-demo.mjs` (MP4, 1920 x 1080, 60 fps) |
| 91 | `90-99 Archive/91 Legacy` | Old versions of files (the repository has no git history) |

The Machbase Neo database for this project is outside the repository: `%USERPROFILE%\Documents\GitHub\machbase-earthquake-db`.
