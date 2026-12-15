// Load the same CSV file into Machbase Neo and into PostgreSQL, and measure the time.
// Machbase: a new tag table SEISMIC_LOAD with the two 1-second rollups (as ingest.py), HTTP append in blocks of 500,000 rows.
// PostgreSQL: a new table seismic_load with the (name, time) index, psql \copy.
// The script drops the two test tables at the end.
// Usage: node load-test.mjs <subset.csv>
import { spawn, execFileSync } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const NEO = "http://127.0.0.1:5654";
const PSQL = "C:/Program Files/PostgreSQL/17/bin/psql.exe";
const PGPASSWORD = readFileSync(new URL("./.pg-test-password", import.meta.url), "utf8").trim();
const FILE = process.argv[2];
const BLOCK = 500000;

async function neo(sql) { const r = await fetch(`${NEO}/db/query?` + new URLSearchParams({ q: sql, format: "json" })); const j = await r.json(); if (!j.success) throw new Error(j.reason + " | " + sql); return j; }
const pg = sql => execFileSync(PSQL, ["-U", "postgres", "-h", "127.0.0.1", "-d", "bench", "-At", "-c", sql], { env: { ...process.env, PGPASSWORD } }).toString().trim();
const lines = () => createInterface({ input: createReadStream(FILE), crlfDelay: Infinity });

// ---- Machbase
try { await neo("DROP TABLE SEISMIC_LOAD CASCADE"); } catch { /* the table does not exist */ }
await neo("CREATE TAG TABLE SEISMIC_LOAD (name VARCHAR(40) PRIMARY KEY, time DATETIME BASETIME, value DOUBLE SUMMARIZED, hf DOUBLE)");
for (const col of ["VALUE", "HF"]) await neo(`CREATE ROLLUP _SEISMIC_LOAD_${col}_1S ON SEISMIC_LOAD(${col}) INTERVAL 1 SEC`);
let t0 = performance.now(), buf = [], n = 0;
const send = async () => { const r = await fetch(`${NEO}/db/write/SEISMIC_LOAD?method=append&timeformat=ns`, { method: "POST", headers: { "Content-Type": "text/csv" }, body: buf.join("\n") });
  const j = await r.json(); if (!j.success) throw new Error(JSON.stringify(j)); n += buf.length; buf = []; };
for await (const l of lines()) { if (!l.trim()) continue; buf.push(l); if (buf.length === BLOCK) await send(); }
if (buf.length) await send();
const mAppend = (performance.now() - t0) / 1000;
// Wait until all rows are visible.
let seen = 0; while ((seen = +(await neo("SELECT COUNT(*) FROM SEISMIC_LOAD")).data.rows[0][0]) < n) await new Promise(r => setTimeout(r, 200));
const mVisible = (performance.now() - t0) / 1000;
console.log(`Machbase: ${n} rows appended in ${mAppend.toFixed(1)} s, all visible after ${mVisible.toFixed(1)} s, ${(n / mVisible / 1e6).toFixed(2)} M rows/s`);
await neo("DROP TABLE SEISMIC_LOAD CASCADE");

// ---- PostgreSQL
pg("DROP TABLE IF EXISTS seismic_load");
pg("CREATE TABLE seismic_load (name varchar(40) NOT NULL, time bigint NOT NULL, value double precision, hf double precision); CREATE INDEX ON seismic_load (name, time);");
t0 = performance.now();
const p = spawn(PSQL, ["-U", "postgres", "-h", "127.0.0.1", "-d", "bench", "-c", "\\copy seismic_load FROM pstdin WITH (FORMAT csv)"], { env: { ...process.env, PGPASSWORD }, stdio: ["pipe", "inherit", "inherit"] });
for await (const l of lines()) { if (!l.trim()) continue; if (!p.stdin.write(l + "\n")) await new Promise(r => p.stdin.once("drain", r)); }
p.stdin.end();
await new Promise(r => p.on("close", r));
const pTime = (performance.now() - t0) / 1000;
const pn = +pg("SELECT count(*) FROM seismic_load");
console.log(`PostgreSQL: ${pn} rows loaded in ${pTime.toFixed(1)} s, ${(pn / pTime / 1e6).toFixed(2)} M rows/s (with index)`);
pg("DROP TABLE seismic_load");
