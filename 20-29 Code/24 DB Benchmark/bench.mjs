// Run the same queries on Machbase Neo and PostgreSQL and print the times.
// Machbase: HTTP /db/query, the server time is the "elapse" value of the reply. One query for each tag, in parallel (the form of the app).
// PostgreSQL: psql with \timing (client time on the same PC). One SQL statement for all tags (the usual form for PostgreSQL).
// Usage: node bench.mjs
// Needs: Neo on 127.0.0.1:5654, PostgreSQL 17 on 127.0.0.1:5432 with database "bench", password in .pg-test-password.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const NEO = "http://127.0.0.1:5654";
const PSQL = "C:/Program Files/PostgreSQL/17/bin/psql.exe";
const PGPASSWORD = readFileSync(new URL("./.pg-test-password", import.meta.url), "utf8").trim();
const RUNS = 3;
const ns = ms => BigInt(ms) * 1000000n;
const DAY = Date.UTC(2026, 9, 26);
const SUB = { a: ns(DAY), b: ns(DAY + 144 * 60000) - 1n };        // subset: 00:00 to 02:24 UTC
const FULL = { a: ns(DAY), b: ns(DAY + 864e5) - 1n };              // full day
const EV = { a: ns(DAY + 3600000), b: ns(DAY + 3600000 + 28000) }; // 28 s window at 01:00 UTC (as one event click)

const el = s => { const m = String(s).match(/([\d.]+)(µs|us|ms|s)/); return m ? +m[1] * ({ "µs": 1e-3, us: 1e-3, ms: 1, s: 1000 })[m[2]] : NaN; };
async function mq(q) { const r = await fetch(`${NEO}/db/query?` + new URLSearchParams({ q, format: "json", timeformat: "ms" })); const j = await r.json(); if (!j.success) throw new Error(j.reason + " | " + q); return { el: el(j.elapse), n: j.data.rows.length, rows: j.data.rows }; }
const tags = (await mq("SELECT NAME FROM V$SEISMIC_STAT")).rows.map(r => r[0]);
const tagList = tags.map(t => `'${t}'`).join(",");

// Machbase: one query for each tag in parallel. Result: wall time (client) and the max server time.
async function machbase(mk) {
  const s = performance.now(); const r = await Promise.all(tags.map(t => mq(mk(t))));
  return { wall: performance.now() - s, server: Math.max(...r.map(x => x.el)), rows: r.reduce((a, x) => a + x.n, 0) };
}
// PostgreSQL: one statement. \timing gives the time in ms.
function pg(sql) {
  const out = execFileSync(PSQL, ["-U", "postgres", "-h", "127.0.0.1", "-d", "bench", "-At", "-c", "\\timing on", "-c", sql],
    { env: { ...process.env, PGPASSWORD }, maxBuffer: 1 << 28 }).toString();
  const t = out.match(/Time: ([\d.]+) ms/g).map(x => +x.match(/[\d.]+/)[0]);
  return { wall: t[t.length - 1], rows: out.split("\n").filter(l => l && !l.startsWith("Time:") && !l.startsWith("Timing")).length };
}
const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
async function rep(label, fn) {
  const r = []; for (let i = 0; i < RUNS; i++) r.push(await fn());
  const w = r.map(x => x.wall), sv = r.map(x => x.server).filter(x => x !== undefined);
  console.log(`${label.padEnd(62)} median ${med(w).toFixed(0).padStart(7)} ms  runs ${w.map(x => x.toFixed(0)).join("/")}` +
    (sv.length ? `  server max ${med(sv).toFixed(0)} ms` : "") + `  rows ${r[0].rows}`);
}

console.log("== 1. Event click: 36 tags, 28 s raw window ==");
await rep("Machbase 310M: 36 queries in parallel", () => machbase(t => `SELECT /*+ SCAN_FORWARD(SEISMIC) */ time, hf FROM SEISMIC WHERE name = '${t}' AND time BETWEEN ${EV.a} AND ${EV.b} LIMIT 10000`));
await rep("PostgreSQL 31M: one query, name IN (36)", async () => pg(`SELECT name, time, hf FROM seismic WHERE name IN (${tagList}) AND time BETWEEN ${EV.a} AND ${EV.b}`));

console.log("== 2. 1-minute MAX/MIN of hf, 36 tags, subset range (2 h 24 min) ==");
await rep("Machbase 310M: ROLLUP, 36 queries in parallel", () => machbase(t => `SELECT ROLLUP('min', 1, time) mt, MAX(hf), MIN(hf) FROM SEISMIC WHERE name = '${t}' AND time BETWEEN ${SUB.a} AND ${SUB.b} GROUP BY mt`));
await rep("Machbase 310M: raw DATE_BIN, 36 queries in parallel", () => machbase(t => `SELECT DATE_BIN('minute', 1, time) mt, MAX(hf), MIN(hf) FROM SEISMIC WHERE name = '${t}' AND time BETWEEN ${SUB.a} AND ${SUB.b} GROUP BY mt`));
await rep("PostgreSQL 31M: raw GROUP BY name, minute", async () => pg(`SELECT name, time / 60000000000 AS mt, MAX(hf), MIN(hf) FROM seismic WHERE time BETWEEN ${SUB.a} AND ${SUB.b} GROUP BY name, mt`));

console.log("== 3. 1-minute MAX/MIN of hf, 36 tags, full day (Machbase only, PostgreSQL has 1/10) ==");
await rep("Machbase 310M: ROLLUP, full day", () => machbase(t => `SELECT ROLLUP('min', 1, time) mt, MAX(hf), MIN(hf) FROM SEISMIC WHERE name = '${t}' AND time BETWEEN ${FULL.a} AND ${FULL.b} GROUP BY mt`));

console.log("== 4. Count the rows of the subset range (full scan of the range) ==");
await rep("Machbase 310M: COUNT(*), 36 queries in parallel", () => machbase(t => `SELECT COUNT(*) FROM SEISMIC WHERE name = '${t}' AND time BETWEEN ${SUB.a} AND ${SUB.b}`));
await rep("PostgreSQL 31M: COUNT(*)", async () => pg(`SELECT COUNT(*) FROM seismic WHERE time BETWEEN ${SUB.a} AND ${SUB.b}`));

console.log("== 5. Last value of one tag ==");
await rep("Machbase 310M: SCAN_BACKWARD LIMIT 1", () => mq(`SELECT /*+ SCAN_BACKWARD(SEISMIC) */ time, hf FROM SEISMIC WHERE name = 'CI.ANG.HHZ' LIMIT 1`).then(r => ({ wall: r.el, server: r.el, rows: r.n })));
await rep("PostgreSQL 31M: ORDER BY time DESC LIMIT 1", async () => pg(`SELECT time, hf FROM seismic WHERE name = 'CI.ANG.HHZ' ORDER BY time DESC LIMIT 1`));
