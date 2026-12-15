// Helpers that know the Earthquake Locator page (20-29 Code/22 App/public/earthquake/index.html).
export const APP = "http://127.0.0.1:5654/public/earthquake/";
export const TITLE = "Earthquake Locator";

export async function waitReady(page) {
  await page.goto(APP, { waitUntil: "load" });
  await page.waitForFunction(() => typeof state !== "undefined" && state.events.length > 0 && drum.base !== null
    && document.getElementById("sSamples").textContent !== "–", { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await tiles(page);
}
export async function tiles(page) {
  await new Promise(r => setTimeout(r, 600));
  await page.waitForFunction(() => [...document.querySelectorAll(".leaflet-tile")].every(t => t.complete), { timeout: 20000 });
  await new Promise(r => setTimeout(r, 400));
}

// Numbers for the subtitles. All come from the page, so the text agrees with the picture.
export function facts(page) {
  return page.evaluate(() => {
    const km = (a, b) => { const R = 6371, r = Math.PI / 180, dy = (a.lat - b.lat) * r, dx = (a.lon - b.lon) * r * Math.cos(a.lat * r); return R * Math.hypot(dx, dy); };
    const pairs = state.usgs.filter(u => u.det_id).map(u => km(u, state.events.find(e => e.id === u.det_id))).sort((a, b) => a - b);
    const med = pairs.length % 2 ? pairs[(pairs.length - 1) / 2] : (pairs[pairs.length / 2 - 1] + pairs[pairs.length / 2]) / 2;
    const samples = document.getElementById("sSamples").textContent;
    return { stations: Object.keys(state.stations).length, events: state.events.length, samples,
      millions: /M/.test(samples) ? parseFloat(samples) : Math.round(+samples.replace(/[^\d]/g, "") / 1e6),
      scan: (+document.getElementById("sScan").textContent.replace(" s", "")).toString(),
      usgs: state.usgs.length, matched: pairs.length, median: med.toFixed(1) };
  });
}

// A point on an event marker. A USGS ring can cover the center, so find a point where the marker itself is on top.
export async function markerPoint(page, id) {
  const p = await page.evaluate(id => {
    const e = state.events.find(x => x.id === id), p = map.latLngToContainerPoint([e.lat, e.lon]),
      r = document.getElementById("map").getBoundingClientRect(), el = mk[id].getElement(), cx = r.left + p.x, cy = r.top + p.y;
    for (let d = 0; d <= 12; d += 2) for (let a = 0; a < 8; a++) {
      const x = cx + d * Math.cos(a * Math.PI / 4), y = cy + d * Math.sin(a * Math.PI / 4);
      if (document.elementFromPoint(x, y) === el) return { x, y };
    }
    return null; }, id);
  if (!p) throw new Error("The event marker is fully covered.");
  return p;
}
// The map position of a place (an event, a station, or a USGS entry).
// `expr` is a JavaScript expression for the page that gives an object with lat and lon.
export const mapPoint = (page, expr) => page.evaluate(`(() => { const o = ${expr}, p = map.latLngToContainerPoint([o.lat, o.lon]),
  r = document.getElementById("map").getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; })()`);
// The point on the energy strip for a time: `minutes` before the origin of an event.
export const stripPoint = (page, id, minutes = 0) => page.evaluate((id, minutes) => {
  const e = state.events.find(x => x.id === id), g = drum.geo, r = document.getElementById("drum").getBoundingClientRect();
  return { x: r.left + g.L0 + (e.origin - minutes * 60000 - g.d0) / 864e5 * (g.W - g.L0 - g.R0), y: r.top + r.height / 2 }; }, id, minutes);
// The point on a pick mark in the zoom-in: the P or S pick of the station nearest to the event.
// The geometry is the same as in paintWaves() of the page.
export const pickPoint = (page, id, phase = "P") => page.evaluate((id, phase) => {
  const e = state.events.find(x => x.id === id), cv = document.getElementById("wave"), r = cv.getBoundingClientRect();
  const stas = Object.entries(state.stations).map(([n, s]) => ({ n, d: Math.hypot(kmBetween(s, e), e.depth) })).sort((a, b) => a.d - b.d);
  const L0 = 74, R0 = 8, top = 6, bottom = 18, rowH = (cv.clientHeight - top - bottom) / stas.length, t0 = e.origin - 2000;
  for (let i = 0; i < stas.length; i++) {
    const p = (state.picks[id] || []).find(p => p.station === stas[i].n.split(".")[1] && p.phase === phase);
    if (p) return { x: r.left + L0 + (p.time - t0) / 28000 * (cv.clientWidth - L0 - R0), y: r.top + top + rowH * (i + .5) };
  }
  return null; }, id, phase);
// The point on the energy strip for a time (epoch ms).
export const stripTimePoint = (page, t) => page.evaluate(t => {
  const g = drum.geo, r = document.getElementById("drum").getBoundingClientRect();
  return { x: r.left + g.L0 + (t - g.d0) / 864e5 * (g.W - g.L0 - g.R0), y: r.top + r.height / 2 }; }, t);
