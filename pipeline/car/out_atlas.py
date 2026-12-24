"""Step 3: gives every chart its texel density and packs all of them into the square atlas (bitmap packer, charts may sit in the holes of others).

Reads charts.npz, writes atlas.npz: uv (triangles, 3, 2), 0...1, v = 0 at the top of the picture; density of every chart in texels per metre.
Plain Python with numpy and scipy.
    FILM_DIR=... BUILD_DIR=... python pipeline/car/out_atlas.py -- size=4096 margin=6"""
import os, re, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
from concurrent.futures import ThreadPoolExecutor
from scipy.fft import irfft2, rfft2

o_ = args(size=4096, margin=6, lo=0.0, hi=0.0); S, CELL = int(o_["size"]), 2; G = S // CELL
z = np.load(path("charts.npz")); U, chart, obj, role, V, T, seen, hero = (z[k] for k in ("U", "chart", "obj", "role", "V", "T", "seen", "hero")); names = [str(n) for n in z["names"]]; U = U.astype(float); K = chart.max() + 1
# texel density relative to the plain body panels; the cockpit camera looks along the bonnet and at the mirrors
DENS = [(r"BACK_", .22), (r"HEAD_REFLECTOR", 1.8), (r"AUX_REFLECTOR", 1.2), (r"HEAD_LENS|AUX_LENS", .5), (r"HEAD_BULB|AUX_BULB|HEAD_PARK", 1.0), (r"BONNET$|MIRROR_SHELL|AUX_SHELL|AUX_RIM|VENT_LOUVRE|WASHER_JET|PIN_|AUX_STAY|AUX_BAR|AUX_FOOT|AUX_SPACER", 2.0), (r"MIRROR_SAIL|SEAL_DOOR|SEAL_WS|COWL", 1.6), (r"SEAL_QUARTER|FRIT", 1.1), (r"MIRROR_GLASS", .7), (r"DECAL_", 2.0), (r"PLATE_REAR|BADGE", 1.7), (r"TAIL_|CORNER_|SHEET_|txt|HUB_CAP|NUTS", 1.5),
        (r"WING|HATCH$|BUMPER_[FR]_FACE|MONO|DOOR_[LR]|DUCKTAIL|SPOILER|FLAP$|HANDLE|PILLAR_VENT|ROOF_SCOOP|GLASS_DOOR", 1.0), (r"ROOF|SKIRT|GLASS_|FRONT_LIP|GRILLE|NOSE|BUMPER|MUDFLAP", .85), (r"RIM_|TYRE_", .85), (r"DISC|CALIPER|UPRIGHT|CALTEXT", .6), (r"GAP_|DUCT|GUTTER|DRIP|TAIL_GASKET|BONNET_SEAL|SEAL_REAR", .6),
        (r"STRUT|SPRING|ARM_|ROD_|TIE_|SHAFT|EXHAUST|SILENCER|TOW", .45), (r"LINER|SUMP|INTERCOOLER|RADIATOR|VENT_TRAY|SCOOP_VOID", .28), (r"FLOOR_PAN|CHASSIS|SILL_BOX|TANK|GEARBOX|CROSSMEMBER|DIFF|BAY_BLOCK", .18)]
fac = np.array([next((d for rx, d in DENS if re.match(rx, base_name(n))), .8) for n in names]); area = np.abs(tri_area(np.concatenate([U, np.zeros(U.shape[:2] + (1,))], -1))); D = np.bincount(chart, area * fac[obj], K) / (np.bincount(chart, area, K) + 1e-20)
vis = np.bincount(chart, area * np.minimum(seen[:, 0] / .12, 1), K) / (np.bincount(chart, area, K) + 1e-20); hr = np.bincount(chart, hero > 0, K) > 0; D *= np.where(hr, 1.0, np.clip(vis, .35, 1) ** .5); D = np.where(hr, np.maximum(D, 1.0), D); a_ = np.bincount(chart, area * (role == 0), K)

# ---- turn every chart so that its box is as small as possible
order = np.argsort(chart, kind="stable"); cut = np.searchsorted(chart[order], np.arange(K + 1)); ang = np.radians(np.arange(0, 90, 2.5)); CS = np.stack([np.cos(ang), np.sin(ang)], 1)
for c in range(K):
    q = order[cut[c]:cut[c + 1]]; p = U[q].reshape(-1, 2); s = p[:: max(1, len(p) // 6000)]; x, y = s @ CS.T, s @ (CS[:, ::-1] * [-1, 1]).T; w, h = np.ptp(x, 0), np.ptp(y, 0); i = np.argmin(w * h + 1e-3 * (w + h) ** 2 + (ang > 0) * 1e-9); cs, sn = CS[i]; r = np.stack([p @ [cs, sn], p @ [-sn, cs]], 1)
    if np.ptp(r[:, 1]) > np.ptp(r[:, 0]): r = np.stack([r[:, 1], -r[:, 0]], 1)
    U[q] = (r - r.min(0)).reshape(-1, 3, 2)
ext = np.zeros((K, 2)); np.maximum.at(ext, chart, U.max(1)); log(K, "charts, weighted area", round(float((area * D[chart] ** 2).sum()), 2), "m2")


def dilate(m, r):
    o = np.zeros_like(m); k = int(math.ceil(r)); h, w = m.shape
    for dy in range(-k, k + 1):
        for dx in range(-k, k + 1):
            if dx * dx + dy * dy <= r * r + .5: o[max(dy, 0):h + min(dy, 0), max(dx, 0):w + min(dx, 0)] |= m[max(-dy, 0):h + min(-dy, 0), max(-dx, 0):w + min(-dx, 0)]
    return o


def mask(c, s):
    """Cells that chart c covers at s texels per metre, incl. half of the gap between charts."""
    f = s * D[c] / CELL; pad = o_["margin"] / 2 / CELL; k = int(math.ceil(pad)) + 1; p = U[order[cut[c]:cut[c + 1]]] * f + k; w, h = np.ceil(ext[c] * f).astype(int) + 2 * k; m = np.zeros((h, w), bool)
    for _, x, y, _, _ in raster(p, w, h): m[y, x] = True
    e = np.concatenate([p[:, [0, 1]], p[:, [1, 2]], p[:, [2, 0]]]); l = np.linalg.norm(e[:, 1] - e[:, 0], axis=1); n = np.minimum(np.ceil(l * 1.5).astype(int) + 1, 6000); t = np.repeat(np.arange(len(e)), n); i = np.arange(len(t)) - np.repeat(np.cumsum(n) - n, n); q = e[t, 0] + (e[t, 1] - e[t, 0]) * (i / np.maximum(n[t] - 1, 1))[:, None]; q = np.minimum(q.astype(int), [w - 1, h - 1]); m[q[:, 1], q[:, 0]] = True
    return dilate(m, pad), k


def pack(s, verbose=False):
    """Places all charts at s texels per metre (density 1). Returns (cells x, cells y, quarter turns, pad) per chart or None."""
    occ = np.zeros((G, G), bool); res = {}; size = ext * (s * D[:, None] / CELL) + 6; todo = np.argsort(-(size[:, 0] * size[:, 1])); F = None; small = []
    for c in todo:
        if size[c].max() <= 26: small.append(c); continue
        m, k = mask(c, s); best = None; Fo = rfft2(occ.astype(float))
        for r in range(4):
            q = np.rot90(m, r); h, w = q.shape
            if h > G or w > G: continue
            a = np.zeros((G, G)); a[:h, :w] = q; f = irfft2(Fo * np.conj(rfft2(a)), (G, G))[:G - h + 1, :G - w + 1] < .5; rows = np.nonzero(f.any(1))[0]
            if len(rows): y = rows[0]; x = int(np.argmax(f[y])); cost = (y + h) + .3 * h + 1e-3 * x; best = min(best, (cost, y, x, r)) if best else (cost, y, x, r)
        if best is None: return None
        _, y, x, r = best; q = np.rot90(m, r); occ[y:y + q.shape[0], x:x + q.shape[1]] |= q; res[c] = (x, y, r, k)
    cls = {}
    for c in small: m, k = mask(c, s); m = m if m.shape[0] <= m.shape[1] else np.rot90(m); cls.setdefault((-(-m.shape[0] // 2) * 2, -(-m.shape[1] // 2) * 2), []).append((c, k, m))
    for (h, w), l in sorted(cls.items(), key=lambda a: -a[0][0] * a[0][1]):
        for turn in (0, 1):
            if not l: break
            hh, ww = (h, w) if not turn else (w, h); sat = np.zeros((G + 1, G + 1), np.int32); sat[1:, 1:] = np.cumsum(np.cumsum(occ, 0, dtype=np.int32), 1); f = (sat[hh:, ww:] - sat[:-hh, ww:] - sat[hh:, :-ww] + sat[:-hh, :-ww]) == 0; y = 0
            while l and y < f.shape[0]:
                x = int(np.argmax(f[y]))
                if not f[y, x]: y += 1; continue
                c, k, m = l.pop(); q = np.rot90(m) if turn else m; occ[y:y + q.shape[0], x:x + q.shape[1]] |= q; r0 = int(m.shape != mask_shape(c, s, k)); res[c] = (x, y, r0 + turn, k); f[max(0, y - hh + 1):y + hh, max(0, x - ww + 1):x + ww] = False
        if l: return None
    return res, occ.mean()


def mask_shape(c, s, k): f = s * D[c] / CELL; w, h = np.ceil(ext[c] * f).astype(int) + 2 * k; return (h, w)


# ---- the largest scale that still fits
W = (area * D[chart] ** 2).sum(); lo, hi = o_["lo"] or math.sqrt(.60 / W) * S, o_["hi"] or math.sqrt(.82 / W) * S; best = None; n = 6
if lo == hi: r = pack(lo); best = (lo, r[0]) if r else sys.exit("does not fit"); log("fits, occupied", round(float(r[1]), 3))
for it in range(3 if lo < hi else 0):
    ss = np.linspace(lo, hi, n + 2)[1:-1] if best else np.linspace(lo, hi, n)
    with ThreadPoolExecutor(n) as ex: rr = list(ex.map(pack, ss))
    fit = [i for i, r in enumerate(rr) if r]; log("tried", [f"{s:.0f}" + (f" ok {r[1]:.2f}" if r else " no") for s, r in zip(ss, rr)])
    if fit: i = fit[-1]; best = (ss[i], rr[i][0]); lo = ss[i]; hi = ss[i + 1] if i + 1 < len(ss) else hi * (1.0 if it else 1.06)
    else: hi = ss[0]
    if best is None: lo *= .85
    elif hi - lo < best[0] * .004: break
s, res = best; uv = np.empty((len(U), 3, 2), np.float32)
for c in range(K):
    x, y, r, k = res[c]; f = s * D[c] / CELL; q = order[cut[c]:cut[c + 1]]; p = U[q] * f + k; h, w = mask_shape(c, s, k)
    for _ in range(r): p = np.stack([p[..., 1], w - p[..., 0]], -1); h, w = w, h                       # np.rot90 of the bitmap
    uv[q] = (p + [x, y]) * CELL / S
log("texels per metre at density 1:", round(float(s), 1), "used", round(float((area * D[chart] ** 2 * (role == 0)).sum() * s * s / S / S), 3)); np.savez(path("atlas.npz"), uv=uv, density=D * s, scale=s); log("saved")
