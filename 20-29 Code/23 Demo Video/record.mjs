// Record the body of the Earthquake Locator showcase.
// Puppeteer operates the app in the local Chrome (kiosk mode). OBS records the Chrome window (1920 x 1080, 60 fps, MP4).
// The body has no captions, no sound, no intro and no outro. It starts and ends with a 2 s hold on the full app.
//
// Before you start:
//   1. Start the Neo test server (start-neo.ps1).
//   2. Start OBS. Enable "Tools > WebSocket Server Settings > Enable WebSocket server".
//
// Usage: node record.mjs "<output folder>" [--rehearse] [--check] [--only <scene id>]
//   --rehearse  Run the scenes 4 times faster without OBS. Use it to find broken selectors. It writes the subtitles as a preview.
//   --check     Save one OBS screenshot of the source. Do not record.
//   --only d    Run one scene only (with --rehearse).
// Output: "<date> Earthquake Locator Showcase Body <take>.mp4", ".en.srt", ".ko.srt" and ".marks.json" in the output folder.
// The marks file has the scene times, the subtitles and the cursor track (1920 x 1080 pixels, milliseconds of video time).
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import puppeteer from "puppeteer";
import { connectObs } from "./lib/obs.mjs";
import { makeStage } from "./lib/stage.mjs";
import { TITLE, facts, waitReady } from "./lib/app.mjs";
import { scenes, TAKE } from "./storyboard.mjs";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const MONITOR_POS = "-1900,100";     // a point on the monitor that shows Chrome (1920 x 1080)
const HOLD = 2000;                   // still time at the start and at the end, for the intro and outro joins
const GAP = 700;                     // pause between two subtitles
const WORDS_PER_SECOND = 2.5;        // the narration voice is slow

const args = process.argv.slice(2);
const OUT_ARG = args.find(a => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--only");
const OUT = OUT_ARG && resolve(OUT_ARG);
const REHEARSE = args.includes("--rehearse"), CHECK = args.includes("--check");
const ONLY = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
if (!OUT) { console.error("Give the output folder."); process.exit(1); }
mkdirSync(OUT, { recursive: true });
const speed = REHEARSE ? 4 : 1;
const base = join(OUT, `${new Date().toISOString().slice(0, 10)} Earthquake Locator Showcase Body ${TAKE}`);

const profileDir = mkdtempSync(join(tmpdir(), "eq-demo-"));
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: false, defaultViewport: null, userDataDir: profileDir,
  ignoreDefaultArgs: ["--enable-automation"],
  args: ["--kiosk", `--window-position=${MONITOR_POS}`, "--force-device-scale-factor=1", "--hide-scrollbars",
    "--no-first-run", "--no-default-browser-check", "--disable-features=Translate",
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"],
});
const page = (await browser.pages())[0];
const s = makeStage(page, speed);
const obs = REHEARSE ? null : await connectObs(OUT);

const srtTime = ms => { const p = (n, w = 2) => String(Math.floor(n)).padStart(w, "0");
  return `${p(ms / 3600000)}:${p(ms / 60000 % 60)}:${p(ms / 1000 % 60)},${p(ms % 1000, 3)}`; };
const srt = (subs, lang) => subs.map((b, i) => `${i + 1}\n${srtTime(b.start)} --> ${srtTime(b.end)}\n${b[lang]}\n`).join("\n");

let failed = null;
try {
  await waitReady(page);
  // Fixed start state: USGS off, the two graphs open, no event selected (a fresh browser profile gives the rest).
  await page.evaluate(() => setUsgs(false));
  await s.install();
  const size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
  console.log(`Chrome viewport: ${size.w} x ${size.h}, device pixel ratio ${size.dpr}`);
  const f = await facts(page);
  console.log("facts", f);

  if (obs) { await obs.setup(); await obs.capture(TITLE); await new Promise(r => setTimeout(r, 1000)); }
  if (CHECK) { await obs.screenshot(join(OUT, "obs-check.png")); console.log("saved obs-check.png"); }
  else {
    // Time 0 is the start of the video. All times in the .srt files and in the marks file use this clock.
    const t0 = obs ? await obs.start() : Date.now(), now = () => (Date.now() - t0) * (REHEARSE ? speed : 1);
    const subs = [], marks = [], v = {};
    s.setClock(now);
    s.track.push({ t: 0, x: s.pos.x, y: s.pos.y, action: "move", start: 0 });
    await s.sleep(HOLD);
    for (const scene of scenes.filter(x => !ONLY || x.id === ONLY)) {
      marks.push({ scene: scene.id, title: scene.title, start: Math.round(now()) });
      for (const beat of scene.beats) {
        const en = beat.en(f, v), ko = beat.ko(f, v), start = now();
        const dur = Math.max(3000, en.split(/\s+/).length / WORDS_PER_SECOND * 1000 + 800);
        subs.push({ en, ko, start, end: start + dur });
        // w(ms) waits until ms after the start of the subtitle. An action uses it to move the cursor when the voice names a thing.
        await beat.act({ s, page, f, v, w: ms => { const left = start + ms - now(); return left > 0 ? s.sleep(left) : null; } });
        const left = start + dur - now();
        if (left > 0) await s.sleep(left);
        await s.sleep(GAP);
      }
    }
    await s.sleep(HOLD + 500);
    marks.push({ scene: "end", start: Math.round(now()) });

    if (obs) {
      const outputPath = await obs.stop();
      const file = base + outputPath.slice(outputPath.lastIndexOf("."));
      if (existsSync(file)) rmSync(file);
      renameSync(outputPath, file);
      console.log("saved", file);
    }
    const tag = REHEARSE ? ".rehearsal" : "";
    writeFileSync(`${base}${tag}.en.srt`, srt(subs, "en"), "utf8");
    writeFileSync(`${base}${tag}.ko.srt`, srt(subs, "ko"), "utf8");
    writeFileSync(`${base}${tag}.marks.json`, JSON.stringify({ facts: f, values: v, holdMs: HOLD, marks, cursor: s.track, subtitles: subs.map(b => ({ ...b, start: Math.round(b.start), end: Math.round(b.end) })) }, null, 2), "utf8");
    console.log(`length ${(now() / 1000).toFixed(1)} s, ${subs.length} subtitles`);
  }
} catch (e) { failed = e; }
finally {
  if (obs) await obs.close();
  await browser.close();
  await new Promise(r => setTimeout(r, 500));
  try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* Windows can keep the profile locked a short time */ }
}
if (failed) { console.error(failed); process.exit(1); }
