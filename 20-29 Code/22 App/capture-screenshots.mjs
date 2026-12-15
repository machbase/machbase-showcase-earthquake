// Capture clean screenshots of the Earthquake Locator app with the local Chrome (headless).
// It uses the Chrome DevTools protocol over the WebSocket that is built into Node 22+, so no extra package is necessary.
// The Neo test server must be running (start-neo.ps1).
//
// Usage: node capture-screenshots.mjs "<output folder>" [event id]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const APP = "http://127.0.0.1:5654/public/earthquake/";
const OUT = process.argv[2];
const EVENT = process.argv[3] || "MB20261026223501";
const PREFIX = `${new Date().toISOString().slice(0, 10)} Earthquake Locator`;
const PORT = 9333;
if (!OUT) { console.error("Give the output folder."); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), "eq-shot-"));
const chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", "about:blank"], { stdio: "ignore" });

async function pageSocket() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(t => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* Chrome is not ready yet */ }
    await sleep(250);
  }
  throw new Error("Chrome did not start.");
}

const ws = new WebSocket(await pageSocket());
await new Promise(r => ws.addEventListener("open", r, { once: true }));
let seq = 0;
const pending = new Map();
ws.addEventListener("message", ev => {
  const m = JSON.parse(ev.data);
  if (!m.id || !pending.has(m.id)) return;
  const { res, rej } = pending.get(m.id); pending.delete(m.id);
  m.error ? rej(new Error(m.error.message)) : res(m.result);
});
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params }));
});
async function js(expr) {
  const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expr, ms = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await js(expr).catch(() => false)) return; await sleep(200); }
  throw new Error("Timeout: " + expr);
}
const viewport = (width, height, deviceScaleFactor) =>
  send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor, mobile: false });
async function load() {
  await send("Page.navigate", { url: APP });
  await waitFor("typeof state !== 'undefined' && state.events.length > 0 && drum.base !== null && $('sSamples').textContent !== '–'");
  await js("document.fonts.ready.then(() => true)");
}
async function tiles() {
  await sleep(800);
  await waitFor("[...document.querySelectorAll('.leaflet-tile')].every(t => t.complete)", 20000);
  await sleep(500);
}
async function shot(name, selector) {
  let clip;
  if (selector) {
    const b = await js(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`);
    clip = { ...b, scale: 1 };
  }
  const { data } = await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
  const file = `${PREFIX} ${name}.png`;
  writeFileSync(join(OUT, file), Buffer.from(data, "base64"));
  console.log("saved", file);
}

try {
  await send("Page.enable");
  await send("Runtime.enable");
  const ev = JSON.stringify(EVENT);

  // 1. The full app: map with all events of the day, the selected event, its waveforms. 3840 x 2160.
  await viewport(1920, 1080, 2);
  await load();
  await js(`setUsgs(false); select(${ev}); true`);
  await sleep(3500);
  await tiles();
  await shot("1 App Overview");

  // 2. The full-width waveform bar with the P and S picks, at high resolution (3840 px wide).
  await viewport(1920, 1080, 2);
  await sleep(500);
  await js(`drawDrum(); drawWaves(state.events.find(e => e.id === ${ev})).then(() => true)`);
  await sleep(800);
  await shot("2 Waveforms P and S Picks", "#wavePanel");

  // 3. Portrait map (9:16) during the replay: the event appears, the P and S wave fronts expand, stations flash.
  await viewport(1356, 1920, 2);
  await load();
  await js(`setUsgs(false);
    document.querySelector(".leaflet-control-zoom").style.display = "none";
    map.options.zoomSnap = 0.25;
    map.fitBounds(L.latLngBounds(Object.values(state.stations).map(s => [s.lat, s.lon])),
      { paddingTopLeft: [50, 190], paddingBottomRight: [50, 230], animate: false });
    true`);
  await tiles();
  // Run the clock at the ring speed (6x) from 1 s before the origin time, so that the clock in the picture
  // agrees with the wave fronts. Pause about 9 s of wave travel after the origin time.
  await js(`(() => { const e = state.events.find(x => x.id === ${ev}); R.speed = WAVE_RATE; seek(e.origin - 1000); startReplay(); return true; })()`);
  await sleep(1650);
  await js("pauseReplay(); true");
  await sleep(300);
  await tiles();
  await shot("3 Map Wave Fronts 9x16", "#map");
} finally {
  try { await send("Browser.close"); } catch { /* Chrome is already closed */ }
  ws.close();
  chrome.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* Windows can keep the profile locked a short time */ }
}
