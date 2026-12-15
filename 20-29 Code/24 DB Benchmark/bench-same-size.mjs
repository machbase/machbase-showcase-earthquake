// Compare the event-window queries at the same data size.
// SEISMIC_SUB (Machbase, 30.9M rows) and seismic (PostgreSQL, 30.9M rows) have the same rows: all 36 tags, 00:00 to 02:24 UTC.
// SEISMIC (Machbase, 310M rows) is the full day, for reference.
// Machbase: server time = "elapse" of /db/query. PostgreSQL: server time = EXPLAIN ANALYZE "Execution Time" (no rows sent),
// time with rows = psql \timing (rows sent to psql).
// Usage: node bench-same-size.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const NEO = "http://127.0.0.1:5654";
const PSQL = "C:/Program Files/PostgreSQL/17/bin/psql.exe";
const PGPASSWORD = readFileSync(new URL("./.pg-test-password", import.meta.url), "utf8").trim();
const K = 7;
const a = 1792976400000000000n, b = a + 28000000000n, b1 = a + 999999999n;   // 28 s and 1 s windows at 01:00 UTC
const el = s => { const m = String(s).match(/([\d.]+)(µs|us|ms|s)/); return m ? +m[1] * ({ "µs": 1e-3, us: 1e-3, ms: 1, s: 1000 })[m[2]] : NaN; };
async function mq(q) { const r = await fetch(`${NEO}/db/query?` + new URLSearchParams({ q, format: "json" })); const j = await r.json(); if (!j.success) throw new Error(j.reason + " | " + q); return el(j.elapse); }
const tags = (await (await fetch(`${NEO}/db/query?q=` + encodeURIComponent("SELECT NAME FROM V$SEISMIC_STAT"))).json()).data.rows.map(r => r[0]);
const IN = `name IN (${tags.map(t => `'${t}'`).join(",")})`;
const med = x => [...x].sort((p, q) => p - q)[Math.floor(x.length / 2)];
const pg = (sql, explain) => {
  const out = execFileSync(PSQL, ["-U", "postgres", "-h", "127.0.0.1", "-d", "bench", "-At", "-c", "\\timing on", "-c", explain ? `EXPLAIN (ANALYZE, TIMING OFF) ${sql}` : sql],
    { env: { ...process.env, PGPASSWORD, LC_MESSAGES: "C" }, maxBuffer: 1 << 28 }).toString();
  return explain ? +out.match(/Execution Time: ([\d.]+)/)[1] : +[...out.matchAll(/Time: ([\d.]+) ms/g)].at(-1)[1];
};
async function rowM(label, sql) {   // sql uses {T} for the table name
  const r = {};
  for (const T of ["SEISMIC_SUB", "SEISMIC"]) { const s = []; for (let i = 0; i < K; i++) s.push(await mq(sql.replaceAll("{T}", T))); r[T] = med(s); }
  return r;
}
const tests = [
  ["1 tag, 1 row (lookup only)", `SELECT time, hf FROM {T} WHERE name = 'CI.ANG.HHZ' AND time BETWEEN ${a} AND ${b} LIMIT 1`, true],
  ["1 tag, 28 s, COUNT", `SELECT COUNT(*) FROM {T} WHERE name = 'CI.ANG.HHZ' AND time BETWEEN ${a} AND ${b}`, true],
  ["36 tags, 1 s, COUNT", `SELECT COUNT(*) FROM {T} WHERE ${IN} AND time BETWEEN ${a} AND ${b1}`, true],
  ["36 tags, 28 s, COUNT", `SELECT COUNT(*) FROM {T} WHERE ${IN} AND time BETWEEN ${a} AND ${b}`, true],
  ["36 tags, 28 s, SUM(hf) (reads all values)", `SELECT SUM(hf) FROM {T} WHERE ${IN} AND time BETWEEN ${a} AND ${b}`, true],
  ["36 tags, 28 s, return 100,800 rows", `SELECT name, time, hf FROM {T} WHERE ${IN} AND time BETWEEN ${a} AND ${b}`, false],
];
console.log("server time, median of " + K + " runs".padEnd(1));
console.log("test".padEnd(46), "Machbase 31M".padStart(13), "Machbase 310M".padStart(14), "PostgreSQL 31M".padStart(15));
for (const [label, sql, explain] of tests) {
  const m = await rowM(label, sql);
  const p = []; for (let i = 0; i < K; i++) p.push(pg(sql.replaceAll("{T}", "seismic"), explain));
  console.log(label.padEnd(46), `${m.SEISMIC_SUB.toFixed(1)} ms`.padStart(13), `${m.SEISMIC.toFixed(1)} ms`.padStart(14),
    `${med(p).toFixed(1)} ms${explain ? "" : " *"}`.padStart(15));
}
console.log("* PostgreSQL time with rows sent to psql (\\timing). The other PostgreSQL times are EXPLAIN ANALYZE, no rows sent.");
// The app form on Machbase: 36 queries, 8 at a time, wall time in this script.
for (const T of ["SEISMIC_SUB", "SEISMIC"]) {
  const w = [];
  for (let i = 0; i < K; i++) { const q = [...tags], s = performance.now();
    await Promise.all(Array.from({ length: 8 }, async () => { while (q.length) { const t = q.shift();
      await fetch(`${NEO}/db/query?` + new URLSearchParams({ q: `SELECT /*+ SCAN_FORWARD(${T}) */ time AS mTime, hf AS mValue FROM ${T} WHERE name = '${t}' AND time BETWEEN ${a} AND ${b} LIMIT 10001`, format: "json" })).then(r => r.text()); } }));
    w.push(performance.now() - s); }
  console.log(`App form on ${T}: 36 queries, 8 at a time, total ${med(w).toFixed(0)} ms`);
}
