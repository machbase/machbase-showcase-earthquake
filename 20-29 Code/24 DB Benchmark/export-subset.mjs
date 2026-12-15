// Export a subset of the SEISMIC table from Machbase Neo to one CSV file, for the load into PostgreSQL.
// The subset: all 36 tags, from 00:00 to 02:24 UTC of 2026-10-26 (1/10 of the day).
// The export goes in 1-minute blocks with all tags, so that the rows arrive in time order as in a live load.
// Usage: node export-subset.mjs <output.csv>
import { createWriteStream } from "node:fs";

const NEO = "http://127.0.0.1:5654";
const DAY = Date.UTC(2026, 9, 26);         // 2026-10-26 00:00 UTC, ms
const MINUTES = 144;                       // 2 h 24 min
const out = createWriteStream(process.argv[2]);
const t0 = performance.now();
let bytes = 0;
for (let m = 0; m < MINUTES; m++) {
  const a = BigInt(DAY + m * 60000) * 1000000n, b = a + 60000000000n - 1n;
  const q = `SELECT name, time, value, hf FROM SEISMIC WHERE time BETWEEN ${a} AND ${b}`;
  const r = await fetch(`${NEO}/db/query?` + new URLSearchParams({ q, format: "csv", timeformat: "ns", heading: "false" }));
  const txt = await r.text();
  bytes += txt.length;
  if (!out.write(txt)) await new Promise(res => out.once("drain", res));
  if (m % 24 === 23) console.log(`${m + 1} min exported, ${(bytes / 1e6).toFixed(0)} MB, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}
await new Promise(res => out.end(res));
console.log(`export done: ${(bytes / 1e6).toFixed(0)} MB in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
