// Record a short demo of the Earthquake Locator app.
// Puppeteer operates the app in the local Chrome (kiosk mode). OBS records the Chrome window through the OBS WebSocket.
//
// Before you start:
//   1. Start the Neo test server (start-neo.ps1).
//   2. Start OBS. Enable "Tools > WebSocket Server Settings > Enable WebSocket server".
//
// Usage: node record-demo.mjs "<output folder>" [--check]
//   --check  Do all steps but do not record. The script saves one OBS screenshot of the source in the output folder.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import puppeteer from "puppeteer";
import OBSWebSocket from "obs-websocket-js";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const APP = "http://127.0.0.1:5654/public/earthquake/";
const EVENT = "MB20261026223501";
const OBS_NAME = "Earthquake Demo";          // OBS profile, scene collection and source name for this script
const MONITOR_POS = "-1900,100";             // a point on the monitor that shows Chrome (1920 x 1080)
const OUT = process.argv[2];
const CHECK = process.argv.includes("--check");
if (!OUT) { console.error("Give the output folder."); process.exit(1); }
mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- OBS
// The script reads the WebSocket password from the OBS configuration file. It does not print the password.
const wsConf = JSON.parse(readFileSync(join(process.env.APPDATA, "obs-studio/plugin_config/obs-websocket/config.json"), "utf8").replace(/^\uFEFF/, ""));
const obs = new OBSWebSocket();
await obs.connect(`ws://127.0.0.1:${wsConf.server_port}`, wsConf.auth_required ? wsConf.server_password : undefined);

const before = {
  profile: (await obs.call("GetProfileList")).currentProfileName,
  scenes: (await obs.call("GetSceneCollectionList")).currentSceneCollectionName,
};
// A separate profile and scene collection keep the settings and scenes of the user unchanged.
async function useObsDemoSetup() {
  const p = await obs.call("GetProfileList");
  if (!p.profiles.includes(OBS_NAME)) await obs.call("CreateProfile", { profileName: OBS_NAME });
  else if (p.currentProfileName !== OBS_NAME) await obs.call("SetCurrentProfile", { profileName: OBS_NAME });
  await sleep(1500);
  const c = await obs.call("GetSceneCollectionList");
  if (!c.sceneCollections.includes(OBS_NAME)) await obs.call("CreateSceneCollection", { sceneCollectionName: OBS_NAME });
  else if (c.currentSceneCollectionName !== OBS_NAME) await obs.call("SetCurrentSceneCollection", { sceneCollectionName: OBS_NAME });
  await sleep(1500);
  await obs.call("SetVideoSettings", { baseWidth: 1920, baseHeight: 1080, outputWidth: 1920, outputHeight: 1080, fpsNumerator: 60, fpsDenominator: 1 });
  for (const [k, v] of [["Mode", "Simple"]]) await obs.call("SetProfileParameter", { parameterCategory: "Output", parameterName: k, parameterValue: v });
  for (const [k, v] of [["RecQuality", "Small"], ["RecFormat2", "hybrid_mp4"]])
    await obs.call("SetProfileParameter", { parameterCategory: "SimpleOutput", parameterName: k, parameterValue: v });
  await obs.call("SetRecordDirectory", { recordDirectory: OUT });
}
async function restoreObs() {
  try {
    if ((await obs.call("GetSceneCollectionList")).currentSceneCollectionName !== before.scenes)
      await obs.call("SetCurrentSceneCollection", { sceneCollectionName: before.scenes });
    await sleep(1000);
    if ((await obs.call("GetProfileList")).currentProfileName !== before.profile)
      await obs.call("SetCurrentProfile", { profileName: before.profile });
  } catch (e) { console.error("Could not restore the OBS profile:", e.message); }
}
// Add a window capture of the demo Chrome window and fit it to the 1920 x 1080 canvas.
async function captureChrome() {
  const sceneName = (await obs.call("GetCurrentProgramScene")).currentProgramSceneName;
  const inputs = (await obs.call("GetInputList")).inputs.map(i => i.inputName);
  if (inputs.includes(OBS_NAME)) await obs.call("RemoveInput", { inputName: OBS_NAME });
  await sleep(500);
  const { sceneItemId } = await obs.call("CreateInput", { sceneName, inputName: OBS_NAME, inputKind: "window_capture",
    inputSettings: { method: 2, cursor: false, client_area: true, priority: 1 } });
  const list = (await obs.call("GetInputPropertiesListPropertyItems", { inputName: OBS_NAME, propertyName: "window" })).propertyItems;
  const win = list.find(i => String(i.itemValue).includes("Earthquake Locator") && String(i.itemValue).includes("chrome.exe"));
  if (!win) throw new Error("OBS does not see the Chrome window. Windows: " + list.map(i => i.itemName).join(" | "));
  await obs.call("SetInputSettings", { inputName: OBS_NAME, inputSettings: { window: win.itemValue } });
  await sleep(1500);
  await obs.call("SetSceneItemTransform", { sceneName, sceneItemId, sceneItemTransform:
    { positionX: 0, positionY: 0, boundsType: "OBS_BOUNDS_SCALE_INNER", boundsWidth: 1920, boundsHeight: 1080, boundsAlignment: 0 } });
  const t = (await obs.call("GetSceneItemTransform", { sceneName, sceneItemId })).sceneItemTransform;
  console.log(`OBS source: ${t.sourceWidth} x ${t.sourceHeight}`);
  return sceneName;
}

// ---------- Chrome
const profileDir = mkdtempSync(join(tmpdir(), "eq-demo-"));
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: false, defaultViewport: null, userDataDir: profileDir,
  ignoreDefaultArgs: ["--enable-automation"],
  args: ["--kiosk", `--window-position=${MONITOR_POS}`, "--force-device-scale-factor=1", "--hide-scrollbars",
    "--no-first-run", "--no-default-browser-check", "--disable-features=Translate",
    "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "--disable-background-timer-throttling"],
});
const page = (await browser.pages())[0];

// The synthetic cursor follows the mouse events that Puppeteer sends. A ring shows each click. The caption is a pill on the map.
async function addOverlay() {
  await page.evaluate(() => {
    const css = document.createElement("style");
    css.textContent = `
      #demoCursor { position: fixed; left: 0; top: 0; z-index: 100000; pointer-events: none; will-change: transform;
        filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
      .demoRing { position: fixed; z-index: 99999; pointer-events: none; width: 44px; height: 44px; margin: -22px 0 0 -22px;
        border: 3px solid #1F5FD6; border-radius: 50%; animation: demoRing .55s ease-out forwards; }
      @keyframes demoRing { from { transform: scale(.25); opacity: .95; } to { transform: scale(1); opacity: 0; } }
      #demoCaption { position: fixed; z-index: 99998; pointer-events: none; top: 78px; left: 0; transform: translateX(-50%);
        background: rgba(22,33,43,.93); color: #fff; font: 500 21px/1.3 Barlow, sans-serif; padding: 10px 20px; border-radius: 8px;
        box-shadow: 0 4px 16px rgba(0,0,0,.25); opacity: 0; transition: opacity .35s; white-space: nowrap; }
      #demoCaption.on { opacity: 1; }`;
    document.head.append(css);
    const cur = document.createElement("div");
    cur.id = "demoCursor";
    cur.innerHTML = `<svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2 4 19 8.6 14.9 11.6 21.6 14.2 20.4 11.2 13.8 17.4 13.6Z" fill="#16212B" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
    const cap = document.createElement("div");
    cap.id = "demoCaption";
    document.body.append(cur, cap);
    const place = (x, y) => { cur.style.transform = `translate(${x - 4}px, ${y - 2}px)`; };
    addEventListener("mousemove", e => place(e.clientX, e.clientY), true);
    addEventListener("mousedown", e => {
      const r = document.createElement("div"); r.className = "demoRing"; r.style.left = e.clientX + "px"; r.style.top = e.clientY + "px";
      document.body.append(r); setTimeout(() => r.remove(), 700);
    }, true);
    window.demoCaption = text => {
      const m = document.getElementById("map").getBoundingClientRect();
      cap.style.left = (m.left + m.width / 2) + "px";
      if (!text) { cap.classList.remove("on"); return; }
      cap.textContent = text; cap.classList.add("on");
    };
  });
}
const caption = text => page.evaluate(t => window.demoCaption(t), text);

// Move the mouse along a straight line with ease-in-out, at about 60 steps for each second.
const pos = { x: 960, y: 620 };
async function glide(x, y, ms = 800) {
  const x0 = pos.x, y0 = pos.y, t0 = Date.now();
  for (;;) {
    const k = Math.min(1, (Date.now() - t0) / ms), e = k < .5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    await page.mouse.move(x0 + (x - x0) * e, y0 + (y - y0) * e);
    if (k >= 1) break;
    await sleep(12);
  }
  pos.x = x; pos.y = y;
}
async function center(selector) {
  return page.$eval(selector, el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
}
async function click(x, y, ms) {
  await glide(x, y, ms); await sleep(180);
  await page.mouse.down(); await sleep(70); await page.mouse.up();
}
async function clickOn(selector, ms) { const c = await center(selector); await click(c.x, c.y, ms); }
async function tiles() {
  await sleep(600);
  await page.waitForFunction(() => [...document.querySelectorAll(".leaflet-tile")].every(t => t.complete), { timeout: 20000 });
  await sleep(400);
}

let failed = null;
try {
  await page.goto(APP, { waitUntil: "load" });
  await page.waitForFunction(() => typeof state !== "undefined" && state.events.length > 0 && drum.base !== null
    && document.getElementById("sSamples").textContent !== "–", { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await tiles();
  await addOverlay();
  await page.mouse.move(pos.x, pos.y);
  const size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
  console.log(`Chrome viewport: ${size.w} x ${size.h}, device pixel ratio ${size.dpr}`);

  await useObsDemoSetup();
  await captureChrome();
  await sleep(1000);

  if (CHECK) {
    const shot = await obs.call("GetSourceScreenshot", { sourceName: OBS_NAME, imageFormat: "png" });
    const file = join(OUT, "obs-check.png");
    writeFileSync(file, Buffer.from(shot.imageData.split(",")[1], "base64"));
    console.log("saved", file);
  } else {
    const facts = await page.evaluate(() => ({ stations: Object.keys(state.stations).length, events: state.events.length,
      samples: document.getElementById("sSamples").textContent }));
    await obs.call("StartRecord");
    await sleep(1200);

    // 1. Overview.
    await caption(`One day of seismic data: ${facts.samples} samples from ${facts.stations} stations in Machbase Neo`);
    await sleep(3200);

    // 2. Select an event on the map. The app reads the waveforms of all stations.
    // A USGS ring can cover the center of the marker. Find a point near the center where the marker itself is on top.
    const mark = await page.evaluate(id => { const e = state.events.find(x => x.id === id), p = map.latLngToContainerPoint([e.lat, e.lon]),
      r = document.getElementById("map").getBoundingClientRect(), el = mk[id].getElement(), cx = r.left + p.x, cy = r.top + p.y;
      for (let d = 0; d <= 12; d += 2) for (let a = 0; a < 8; a++) {
        const x = cx + d * Math.cos(a * Math.PI / 4), y = cy + d * Math.sin(a * Math.PI / 4);
        if (document.elementFromPoint(x, y) === el) return { x, y };
      }
      return null; }, EVENT);
    if (!mark) throw new Error("The event marker is fully covered.");
    await caption("Click an event to see its waveforms");
    await click(mark.x, mark.y, 1100);
    await page.waitForFunction(id => waveCache.id === id, { timeout: 20000 }, EVENT);
    const read = await page.evaluate(() => ({ n: waveCache.n.toLocaleString("en-US"), ms: waveCache.ms.toFixed(0) }));
    await caption(`${read.n} samples read from Machbase Neo in ${read.ms} ms`);
    const wave = await center("#wave");
    await glide(wave.x, wave.y, 1000);
    await sleep(2400);

    // 3. Channel toggles.
    await caption("Show one channel or all three");
    await clickOn('.chans button[data-c="HHN"]', 700); await sleep(500);
    await clickOn('.chans button[data-c="HHE"]', 450); await sleep(1500);
    await clickOn('.chans button[data-c="HHN"]', 450); await sleep(350);
    await clickOn('.chans button[data-c="HHE"]', 450); await sleep(900);

    // 4. USGS toggle.
    await caption("Compare each event with the official USGS position");
    await clickOn("#usgsToggle", 1000); await sleep(1700);
    await clickOn("#usgsToggle", 300); await sleep(1700);

    // 5. Replay the day. Then move the replay clock to a time before the selected event.
    await caption(`Replay the day: ${facts.events} events located from the stored waveforms`);
    await clickOn("#play", 1100);
    await glide(pos.x + 330, pos.y - 150, 900);
    await sleep(6000);
    await caption("Move the replay clock on the energy strip");
    const seekTo = await page.evaluate(id => { const e = state.events.find(x => x.id === id), g = drum.geo,
      r = document.getElementById("drum").getBoundingClientRect();
      return { x: r.left + g.L0 + (e.origin - 20 * 60000 - g.d0) / 864e5 * (g.W - g.L0 - g.R0), y: r.top + r.height / 2 }; }, EVENT);
    await click(seekTo.x, seekTo.y, 1000);
    await page.waitForFunction(() => !R.playing, { timeout: 30000 });
    await sleep(2500);

    // 6. Back to the full day.
    await caption("Show all events of the day");
    await clickOn("#showAll", 900);
    await sleep(2500);
    await caption("");
    await sleep(800);

    const { outputPath } = await obs.call("StopRecord");
    await sleep(2500);
    const ext = outputPath.slice(outputPath.lastIndexOf("."));
    const file = join(OUT, `${new Date().toISOString().slice(0, 10)} Earthquake Locator Demo${ext}`);
    if (existsSync(file)) rmSync(file);
    renameSync(outputPath, file);
    console.log("saved", file);
  }
} catch (e) {
  failed = e;
  try { if ((await obs.call("GetRecordStatus")).outputActive) await obs.call("StopRecord"); } catch { /* OBS is not recording */ }
} finally {
  await restoreObs();
  await obs.disconnect();
  await browser.close();
  await sleep(500);
  try { rmSync(profileDir, { recursive: true, force: true }); } catch { /* Windows can keep the profile locked a short time */ }
}
if (failed) { console.error(failed); process.exit(1); }
