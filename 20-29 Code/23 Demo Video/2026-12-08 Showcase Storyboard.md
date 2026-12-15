# Showcase Storyboard: Earthquake Locator (draft 2)

Status: draft. The user has not approved the subtitle text. Take 1 is recorded from this storyboard.

## 1. What the video must prove

**Machbase Neo keeps 310 million raw seismic samples and answers fast enough to find and locate earthquakes interactively.**

## 2. Rules from the "Prepare" session (2026-12-08)

| Item | Rule |
|---|---|
| Body | One file. No intro, no outro, no captions in the picture, no sound. |
| Joins | The body starts and ends with a 2 s hold on a calm full view of the app. A different script attaches the intro, the app description and the end card. |
| Subtitles | A separate `.srt` file. Korean is the main language. English is also supplied. Japanese is made later. |
| Narration | One voice line for each subtitle, on the subtitle time. Slow voice: about 2.5 English words for each second, with a pause between subtitles. |
| First subtitle | It does not say the topic again. The intro says it. |
| Format | 1920 x 1080, MP4 (H.264), 60 fps. |
| Content | Say that the data is a replay. Numbers in the text agree with the picture. No private data on the screen. UI text in English. |
| Cursor | Move slowly. Stop for 1 to 2 s on each thing that the subtitle names. |

## 3. Plot

The subtitle text is in `storyboard.mjs` (English and Korean). Numbers come from the page during the take.

| # | Scene | Start (take 1) | What the viewer sees |
|---|---|---|---|
| a | Overview | 0:02 | Map, day selector, stations, event count. The text says that the day is a replay of 2026-10-26. |
| b | Data in Machbase Neo | 0:22 | Three channels, 100 samples each second, 310 million samples in one tag table. |
| c | Network energy strip | 0:35 | The 24 h strip, the one-second rollup, the scan time, the event marks. |
| d | Select one event | 0:59 | Click on the map. Zoom-in waveforms, read time, P and S picks, channel switches, position and depth. |
| e | USGS position | 1:37 | Switch on. Blue rings, difference for this event, 24 of 33 found, median 1.1 km. |
| f | Day replay | 2:01 | Replay at 1800×. Click on the strip to move the clock. |
| g | Close | 2:21 | All events. One page, SQL over HTTP, no other back end. |

Length of take 1: 2 min 38 s, 24 subtitles.

## 4. How the script is organized

```
23 Demo Video/
  storyboard.mjs   The plot as data: scenes, beats (subtitle en + ko, action)
  record.mjs       The runner: Chrome, OBS, scenes in sequence, .srt and marks files
  lib/stage.mjs    Synthetic cursor, click ring, smooth cursor movement
  lib/app.mjs      Page helpers: wait for load, facts, marker point, strip point
  lib/obs.mjs      OBS WebSocket: profile, scene, window capture, start and stop
```

1. One beat is one subtitle and one action. The runner gives each subtitle its time from the word count.
2. The runner writes `.en.srt`, `.ko.srt` and `.marks.json` (scene times, facts) with the real times of the take.
3. `--rehearse` runs 4 times faster without OBS. `--only d` runs one scene. `--check` saves one OBS screenshot.

Command: `node record.mjs "..\..\30-39 Results\34 Videos"`

## 5. Open points

1. The user must approve the subtitle text (English and Korean).
2. The scan time on the screen is about 0.3 s (parallel rollup queries). The "Prepare" session expected about 1.1 s.
3. The MP4 has a silent audio track from OBS. This PC has no FFmpeg to remove it.
4. Zooms are not in the take.

## 6. Changes

| Date | Change |
|---|---|
| 2026-12-08 | Draft 1 |
| 2026-12-08 | Draft 2: rules from the "Prepare" session, body only, separate subtitles, take 1 recorded |
| 2026-12-08 | Take 2: 15 lines that the user audited. Scenes: overview, data, select one event, USGS position, day replay, close. |
| 2026-12-08 | Take 3: the day replay moves to scene b (after the overview) and runs the full day. The cursor goes to the named thing at the start of each line and stays. `marks.json` has a cursor track. Time 0 is the OBS start command. Sections 3 and 5 describe take 1. `storyboard.mjs` is the current plot. |
| 2026-12-08 | Take 4: 11 lines that the user audited. The replay runs to the half of the day in scene b and continues under the two last lines. During the replay the cursor is on the play button. |
