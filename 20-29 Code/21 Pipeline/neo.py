"""Small Machbase Neo HTTP client (query, CSV append).

The local test server runs without HTTP token auth (see start-neo.ps1).
Set the environment variable NEO_TOKEN to send a client token.
"""
import io
import os
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
import requests

import config as C

PARALLEL = 12

NOT_RUNNING = (
    f"Cannot connect to Machbase Neo at {C.NEO}.\n"
    "Start Neo in a separate PowerShell window, from the repository folder, and keep that window open:\n"
    '  & ".\\20-29 Code\\21 Pipeline\\start-neo.ps1"\n'
    "Then run this step again."
)


class _NeoSession(requests.Session):
    """Session that stops with a clear message when Neo does not answer."""

    def request(self, method, url, *args, **kwargs):
        try:
            return super().request(method, url, *args, **kwargs)
        except requests.ConnectionError:
            raise SystemExit(NOT_RUNNING) from None


_session = _NeoSession()
_session.mount("http://", requests.adapters.HTTPAdapter(pool_maxsize=PARALLEL))
if os.environ.get("NEO_TOKEN"):
    _session.headers["Authorization"] = f"Bearer {os.environ['NEO_TOKEN']}"


def execute(sql: str) -> dict:
    """Run a statement. Return the JSON reply."""
    r = _session.post(f"{C.NEO}/db/query", json={"q": sql}, timeout=600)
    j = r.json()
    if not j.get("success", False):
        raise RuntimeError(f"{j.get('reason')}: {sql[:300]}")
    return j


def query_df(sql: str, timeformat: str = "ns") -> pd.DataFrame:
    """Run a SELECT. Return a DataFrame (times as int64 ns)."""
    params = {"q": sql, "format": "csv", "timeformat": timeformat}
    r = _session.get(f"{C.NEO}/db/query", params=params, timeout=600)
    if r.status_code != 200:
        raise RuntimeError(f"{r.status_code} {r.text[:300]}: {sql[:300]}")
    if not r.text.strip():
        return pd.DataFrame()
    return pd.read_csv(io.StringIO(r.text))


def query_tags_df(names: list[str], sql_for, timeformat: str = "ns") -> pd.DataFrame:
    """Run one SELECT for each tag, in parallel. Return one DataFrame with `name` as the first column.

    `sql_for(name)` gives the SELECT for one tag. The SELECT must not return the name column.
    Machbase reads one tag in each query faster than many tags with `name IN (...)`.
    """
    def one(name: str) -> pd.DataFrame:
        df = query_df(sql_for(name), timeformat)
        df.insert(0, "name", name)
        return df

    with ThreadPoolExecutor(max_workers=PARALLEL) as pool:
        parts = list(pool.map(one, names))
    return pd.concat(parts, ignore_index=True)


def append_csv(table: str, body: bytes) -> None:
    """Write CSV rows (name,time_ns,value) with the append method."""
    url = f"{C.NEO}/db/write/{table}?method=append&timeformat=ns"
    r = _session.post(url, data=body, headers={"Content-Type": "text/csv"}, timeout=600)
    j = r.json()
    if not j.get("success", False):
        raise RuntimeError(f"append failed: {j}")
