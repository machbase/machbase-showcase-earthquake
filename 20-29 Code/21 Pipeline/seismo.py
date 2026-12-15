"""Seismology core: velocity model, travel times, pickers, locator, magnitude.

All functions work on numpy arrays. They do not know where the data comes from.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np
from scipy.interpolate import RegularGridInterpolator
from scipy.signal import butter, sosfilt

# ---------------------------------------------------------------------------
# 1-D velocity model for Southern California (Hadley and Kanamori, 1977).
# Layer tops (km below sea level) and P velocity (km/s). Vp/Vs = 1.73.
LAYER_TOPS = np.array([0.0, 5.5, 16.0, 32.0])
VP = np.array([5.5, 6.3, 6.7, 7.8])
VPVS = 1.73
VS = VP / VPVS

KM_PER_DEG = 111.19


def _first_arrival(x_km: np.ndarray, z_km: float, v: np.ndarray) -> np.ndarray:
    """First-arrival time (s) from a source at depth z to the surface, flat layers."""
    tops = LAYER_TOPS
    nl = len(v)
    k = int(np.searchsorted(tops, z_km, side="right") - 1)  # layer of the source
    # thickness of each layer that the up-going ray crosses
    d_up = np.zeros(nl)
    for i in range(k):
        d_up[i] = tops[i + 1] - tops[i]
    d_up[k] = z_km - tops[k]

    # Direct wave: sample the ray parameter, then interpolate T(X).
    vmax = v[: k + 1].max()
    p = np.linspace(0.0, 1.0 / vmax * (1 - 1e-9), 4000)
    X = np.zeros_like(p)
    T = np.zeros_like(p)
    for i in range(k + 1):
        if d_up[i] <= 0:
            continue
        c = np.sqrt(1.0 - (p * v[i]) ** 2)
        X += d_up[i] * p * v[i] / c
        T += d_up[i] / (v[i] * c)
    t_best = np.interp(x_km, X, T, right=np.inf)
    # beyond the last sampled X, the direct wave is nearly horizontal in the fastest layer
    far = x_km > X[-1]
    if np.any(far):
        t_best = np.where(far, T[-1] + (x_km - X[-1]) / vmax, t_best)

    # Head waves along each interface below the source layer.
    for j in range(k, nl - 1):
        vh = v[j + 1]
        if vh <= v[: j + 1].max():
            continue
        ph = 1.0 / vh
        t0 = 0.0
        xc = 0.0
        for i in range(j + 1):
            down = (tops[i + 1] - max(tops[i], z_km)) if tops[i + 1] > z_km else 0.0
            up = tops[i + 1] - tops[i] if i < j + 1 else 0.0
            up = min(up, tops[i + 1] - tops[i])
            dd = down + up
            q = math.sqrt(1.0 / v[i] ** 2 - ph ** 2)
            t0 += dd * q
            xc += dd * ph * v[i] / math.sqrt(1 - (ph * v[i]) ** 2)
        th = np.where(x_km >= xc, t0 + x_km * ph, np.inf)
        t_best = np.minimum(t_best, th)
    return t_best


@dataclass
class TravelTimes:
    dist: np.ndarray
    depth: np.ndarray
    tp: np.ndarray
    ts: np.ndarray
    _ip: RegularGridInterpolator = field(init=False, repr=False)
    _is: RegularGridInterpolator = field(init=False, repr=False)

    def __post_init__(self):
        kw = dict(bounds_error=False, fill_value=None)
        self._ip = RegularGridInterpolator((self.dist, self.depth), self.tp, **kw)
        self._is = RegularGridInterpolator((self.dist, self.depth), self.ts, **kw)

    def p(self, dist_km, depth_km):
        d, z = np.broadcast_arrays(np.asarray(dist_km, float), np.asarray(depth_km, float))
        return self._ip(np.stack([d.ravel(), z.ravel()], -1)).reshape(d.shape)

    def s(self, dist_km, depth_km):
        d, z = np.broadcast_arrays(np.asarray(dist_km, float), np.asarray(depth_km, float))
        return self._is(np.stack([d.ravel(), z.ravel()], -1)).reshape(d.shape)


def build_travel_times(max_dist=200.0, ddist=0.5, max_depth=30.0, ddepth=0.25) -> TravelTimes:
    dist = np.arange(0.0, max_dist + ddist, ddist)
    depth = np.arange(0.0, max_depth + ddepth, ddepth)
    tp = np.zeros((len(dist), len(depth)))
    ts = np.zeros_like(tp)
    for j, z in enumerate(depth):
        tp[:, j] = _first_arrival(dist, max(z, 1e-3), VP)
        ts[:, j] = _first_arrival(dist, max(z, 1e-3), VS)
    return TravelTimes(dist, depth, tp, ts)


# ---------------------------------------------------------------------------
# Signal processing and picking

def bandpass(x: np.ndarray, sr: float, fmin=2.0, fmax=15.0, order=4) -> np.ndarray:
    sos = butter(order, [fmin, fmax], btype="bandpass", fs=sr, output="sos")
    return sosfilt(sos, x - np.mean(x[: max(1, int(sr))]))


def sta_lta(x: np.ndarray, nsta: int, nlta: int) -> np.ndarray:
    """Classic STA/LTA on x**2. The LTA window ends where the STA window starts."""
    e = np.asarray(x, float) ** 2
    c = np.concatenate([[0.0], np.cumsum(e)])
    n = len(e)
    r = np.zeros(n)
    i = np.arange(nlta + nsta, n + 1)
    sta = (c[i] - c[i - nsta]) / nsta
    lta = (c[i - nsta] - c[i - nsta - nlta]) / nlta
    r[i - 1] = sta / np.maximum(lta, 1e-20)
    return r


def aic_pick(x: np.ndarray) -> int:
    """Akaike Information Criterion picker (Maeda, 1985). Return the onset index."""
    n = len(x)
    if n < 10:
        return 0
    x = np.asarray(x, float)
    c1 = np.cumsum(x ** 2)
    s1 = np.cumsum(x)
    k = np.arange(1, n - 1)
    var1 = c1[k - 1] / k - (s1[k - 1] / k) ** 2
    c2 = c1[-1] - c1[k - 1]
    s2 = s1[-1] - s1[k - 1]
    var2 = c2 / (n - k) - (s2 / (n - k)) ** 2
    aic = k * np.log(np.maximum(var1, 1e-20)) + (n - k - 1) * np.log(np.maximum(var2, 1e-20))
    return int(k[np.argmin(aic[2:-2]) + 2])


def pick_p(z: np.ndarray, sr: float, i_from: int, i_to: int, thr=4.0):
    """Find a P onset in z (already band-passed) between two indexes.

    Return (index, snr) or None.
    """
    nsta, nlta = int(0.3 * sr), int(3.0 * sr)
    r = sta_lta(z, nsta, nlta)
    i_from = max(i_from, nsta + nlta)
    seg = r[i_from:i_to]
    if len(seg) == 0 or seg.max() < thr:
        return None
    # A noise burst before the event gives a small ratio. Use the first crossing of a
    # level that is relative to the strongest arrival in the window.
    level = max(thr, 0.3 * seg.max())
    trig = i_from + int(np.nonzero(seg > level)[0][0])
    a, b = max(0, trig - int(1.0 * sr)), min(len(z), trig + int(0.25 * sr))
    onset = a + aic_pick(z[a:b])
    noise = np.sqrt(np.mean(z[max(0, onset - int(2 * sr)):onset - int(0.1 * sr)] ** 2) + 1e-20)
    signal = np.max(np.abs(z[onset:onset + int(1.0 * sr)]))
    return onset, float(signal / noise)


def pick_s(h: np.ndarray, sr: float, i_pred: int, half_window: float = 1.5, min_after: int = 0):
    """Find an S onset near a predicted index on a horizontal trace (band-passed).

    Return (index, snr) or None.
    """
    w = int(half_window * sr)
    a = max(min_after, i_pred - w)
    b = min(len(h), i_pred + w)
    if b - a < int(0.5 * sr):
        return None
    onset = a + aic_pick(h[a:b])
    pre = h[max(0, onset - int(0.8 * sr)):onset]
    post = h[onset:onset + int(0.8 * sr)]
    if len(pre) < 10 or len(post) < 10:
        return None
    snr = float(np.sqrt(np.mean(post ** 2)) / (np.sqrt(np.mean(pre ** 2)) + 1e-20))
    return onset, snr


# ---------------------------------------------------------------------------
# Location

def lonlat_to_km(lon, lat, lon0, lat0):
    x = (np.asarray(lon) - lon0) * KM_PER_DEG * math.cos(math.radians(lat0))
    y = (np.asarray(lat) - lat0) * KM_PER_DEG
    return x, y


@dataclass
class Pick:
    station: str
    phase: str      # "P" or "S"
    time: float     # seconds since the reference time
    weight: float = 1.0


@dataclass
class Location:
    lat: float
    lon: float
    depth: float
    origin: float          # seconds since the reference time
    rms: float
    err_h: float           # km, 1 sigma, major semi-axis
    err_z: float           # km, 1 sigma
    gap: float             # largest azimuthal gap (deg)
    n_p: int
    n_s: int
    residuals: dict


def _predict(tt: TravelTimes, sta_xyz, phases, ex, ey, ez):
    """Predicted times for each pick at grid nodes. ex/ey/ez broadcast together."""
    out = []
    for (sx, sy, se), ph in zip(sta_xyz, phases):
        d = np.hypot(ex - sx, ey - sy)
        zz = np.clip(ez, 0.0, tt.depth[-1])
        if ph == "P":
            t = tt.p(d, zz) + se / VP[0]
        else:
            t = tt.s(d, zz) + se / VS[0]
        out.append(t)
    return np.stack(out, -1)


def locate(picks: list[Pick], stations: dict, tt: TravelTimes, lon0: float, lat0: float,
           half_width_km=80.0, max_depth=25.0) -> Location | None:
    """Grid search location with an L1 misfit, then a fine grid and a linear error estimate.

    stations: name -> (lon, lat, elevation_m)
    """
    if sum(1 for p in picks if p.phase == "P") < 4:
        return None
    sta_xyz = []
    for p in picks:
        lon, lat, elev = stations[p.station]
        x, y = lonlat_to_km(lon, lat, lon0, lat0)
        sta_xyz.append((float(x), float(y), max(elev, 0.0) / 1000.0))
    phases = [p.phase for p in picks]
    tobs = np.array([p.time for p in picks])
    w = np.array([p.weight for p in picks])

    def search(xs, ys, zs):
        EX, EY, EZ = np.meshgrid(xs, ys, zs, indexing="ij")
        pred = _predict(tt, sta_xyz, phases, EX[..., None], EY[..., None], EZ[..., None])
        res = tobs - pred
        # weighted median origin time is approximated with the median
        org = np.median(res, axis=-1)
        mis = np.sum(w * np.abs(res - org[..., None]), axis=-1)
        i = np.unravel_index(np.argmin(mis), mis.shape)
        return xs[i[0]], ys[i[1]], zs[i[2]]

    # start from the first P station area
    x0, y0, z0 = search(np.arange(-half_width_km, half_width_km + 0.1, 2.0),
                        np.arange(-half_width_km, half_width_km + 0.1, 2.0),
                        np.arange(0.0, max_depth + 0.1, 2.0))
    x0, y0, z0 = search(np.arange(x0 - 3, x0 + 3.01, 0.25), np.arange(y0 - 3, y0 + 3.01, 0.25),
                        np.arange(max(0, z0 - 3), min(max_depth, z0 + 3) + 0.01, 0.25))

    # Least-squares refinement and error estimate (Geiger step, a few iterations).
    # Times are relative to the first pick, so the origin time stays a small number.
    t_ref = float(tobs.min())
    tobs = tobs - t_ref
    pred = _predict(tt, sta_xyz, phases, np.array(x0), np.array(y0), np.array(z0))
    m = np.array([x0, y0, z0, float(np.median(tobs - pred))])
    m_grid = m.copy()

    def f(mm):
        return _predict(tt, sta_xyz, phases, np.array(mm[0]), np.array(mm[1]), np.array(mm[2])) + mm[3]

    def l1(mm):
        return float(np.sum(w * np.abs(tobs - f(mm))))

    for _ in range(6):
        r = tobs - f(m)
        G = np.zeros((len(tobs), 4))
        for k, h in enumerate([0.05, 0.05, 0.05]):
            dm = np.zeros(4)
            dm[k] = h
            G[:, k] = (f(m + dm) - f(m - dm)) / (2 * h)
        G[:, 3] = 1.0
        W = np.diag(w)
        try:
            dm = np.linalg.lstsq(np.sqrt(W) @ G, np.sqrt(W) @ r, rcond=None)[0]
        except np.linalg.LinAlgError:
            break
        dm[:3] = np.clip(dm[:3], -2, 2)
        dm[3] = float(np.clip(dm[3], -1, 1))
        m = m + dm
        m[2] = float(np.clip(m[2], 0.0, max_depth))
        if np.all(np.abs(dm[:3]) < 0.01):
            break
    if not np.all(np.isfinite(m)) or l1(m) > l1(m_grid) * 1.05:
        m = m_grid
    r = tobs - f(m)
    G = np.zeros((len(tobs), 4))
    for k in range(3):
        dm = np.zeros(4)
        dm[k] = 0.05
        G[:, k] = (f(m + dm) - f(m - dm)) / 0.1
    G[:, 3] = 1.0
    n = len(tobs)
    rms = float(np.sqrt(np.sum(w * r ** 2) / np.sum(w)))
    sigma = max(rms, 0.05) * math.sqrt(n / max(n - 4, 1))
    try:
        cov = sigma ** 2 * np.linalg.inv(G.T @ np.diag(w) @ G)
        ch = cov[:2, :2]
        err_h = float(math.sqrt(max(np.linalg.eigvalsh(ch).max(), 0)))
        err_z = float(math.sqrt(max(cov[2, 2], 0)))
    except np.linalg.LinAlgError:
        err_h = err_z = float("nan")

    lat = lat0 + m[1] / KM_PER_DEG
    lon = lon0 + m[0] / (KM_PER_DEG * math.cos(math.radians(lat0)))
    az = sorted({round(math.degrees(math.atan2(sx - m[0], sy - m[1])) % 360, 1)
                 for (sx, sy, _), ph in zip(sta_xyz, phases) if ph == "P"})
    gaps = [(az[(i + 1) % len(az)] - az[i]) % 360 for i in range(len(az))] if len(az) > 1 else [360.0]
    return Location(lat=float(lat), lon=float(lon), depth=float(m[2]), origin=float(m[3]) + t_ref, rms=rms,
                    err_h=err_h, err_z=err_z, gap=float(max(gaps) if len(az) > 1 else 360.0),
                    n_p=phases.count("P"), n_s=phases.count("S"),
                    residuals={f"{p.station}.{p.phase}": round(float(x), 3) for p, x in zip(picks, r)})


# ---------------------------------------------------------------------------
# Back-projection: stack the characteristic functions of all stations

def characteristic(x: np.ndarray, sr: float, decim: int = 5, sta=0.3, lta=3.0, cap=12.0) -> np.ndarray:
    """STA/LTA - 1, capped, decimated with a block maximum (sr / decim samples per second)."""
    r = sta_lta(x, int(sta * sr), int(lta * sr))
    r = np.clip(r - 1.0, 0.0, cap) / cap
    n = len(r) // decim
    return r[: n * decim].reshape(n, decim).max(axis=1)


def backproject(cf_p: dict, cf_s: dict, cf_rate: float, t_start: float, stations: dict, tt: TravelTimes,
                lon0: float, lat0: float, t_lo: float, t_hi: float,
                half_km=64.0, step_km=4.0, depths=(3.0, 7.0, 11.0, 15.0, 19.0), center=(0.0, 0.0)):
    """Grid search of (x, y, z, t0) that maximizes the stack of P and S characteristic functions.

    cf_p / cf_s: station -> array (rate cf_rate, starting at t_start). t_lo / t_hi: origin time range.
    Return (x, y, z, t0, stack_value, n_stations).
    """
    names = [s for s in cf_p if s in stations]
    if len(names) < 4:
        return None
    sx = np.array([lonlat_to_km(stations[s][0], stations[s][1], lon0, lat0) for s in names], float)
    se = np.array([max(stations[s][2], 0.0) / 1000.0 for s in names])
    xs = np.arange(center[0] - half_km, center[0] + half_km + 1e-6, step_km)
    ys = np.arange(center[1] - half_km, center[1] + half_km + 1e-6, step_km)
    EX, EY, EZ = np.meshgrid(xs, ys, np.asarray(depths, float), indexing="ij")
    ex, ey, ez = EX.ravel(), EY.ravel(), EZ.ravel()
    d = np.hypot(ex[:, None] - sx[None, :, 0], ey[:, None] - sx[None, :, 1])
    tp = tt.p(d, ez[:, None]) + se[None, :] / VP[0]
    ts = tt.s(d, ez[:, None]) + se[None, :] / VS[0]
    t0s = np.arange(t_lo, t_hi, 1.0 / cf_rate)
    P = np.stack([cf_p[s] for s in names])                       # stations x samples
    Sx = np.stack([cf_s.get(s, np.zeros_like(cf_p[s])) for s in names])
    nsamp = P.shape[1]
    best = (-1.0, 0, 0)
    for k, t0 in enumerate(t0s):
        ip = np.clip(np.round((t0 + tp - t_start) * cf_rate).astype(int), 0, nsamp - 1)
        is_ = np.clip(np.round((t0 + ts - t_start) * cf_rate).astype(int), 0, nsamp - 1)
        rows = np.arange(len(names))[None, :]
        stack = P[rows, ip].sum(axis=1) + 0.7 * Sx[rows, is_].sum(axis=1)
        j = int(np.argmax(stack))
        if stack[j] > best[0]:
            best = (float(stack[j]), j, k)
    v, j, k = best
    return float(ex[j]), float(ey[j]), float(ez[j]), float(t0s[k]), v, len(names)


# ---------------------------------------------------------------------------
# Local magnitude (Hutton and Boore, 1987, Southern California)

WA_POLES = [-6.283 + 4.7124j, -6.283 - 4.7124j]
WA_GAIN = 2080.0


def wood_anderson_trace(vel_ms: np.ndarray, sr: float) -> np.ndarray:
    """Wood-Anderson displacement (mm) from a ground-velocity trace (m/s).

    The WA response on velocity is G s / ((s - p1)(s - p2)). A 0.7 Hz high-pass removes the microseism.
    """
    from scipy.signal import bilinear_zpk, zpk2sos, sosfiltfilt
    x = np.asarray(vel_ms, float)
    x = x - np.linspace(x[: int(sr)].mean(), x[-int(sr):].mean(), len(x))
    n_tap = int(2 * sr)
    win = np.ones(len(x))
    win[:n_tap] = 0.5 * (1 - np.cos(np.linspace(0, np.pi, n_tap)))
    win[-n_tap:] = win[:n_tap][::-1]
    x = sosfiltfilt(butter(2, 0.7, btype="highpass", fs=sr, output="sos"), x * win)
    zd, pd_, kd = bilinear_zpk(np.array([0.0]), np.array(WA_POLES), WA_GAIN, sr)
    return sosfilt(zpk2sos(zd, pd_, kd), x) * 1000.0


def ml_hutton_boore(amp_mm: float, hypo_km: float) -> float:
    r = max(hypo_km, 1.0)
    return math.log10(max(amp_mm, 1e-12)) + 1.11 * math.log10(r / 100.0) + 0.00189 * (r - 100.0) + 3.0
