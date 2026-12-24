"""Occluder hull: a simple mesh that hides the world behind the cabin before anything expensive is drawn. It must never be larger than the real silhouette, from any place within R of the film's camera, whatever the direction.
How: rays from the camera in all directions find the surface that is seen from there. A point of this net is kept if, seen from every eye of a set, the rays that pass 10 mm beside it end on something opaque, too.
Away from the borders of these areas the net is replaced by a smooth film behind the real surface (nothing can be seen there anyway), then it is simplified to less than 6000 triangles and tested with fresh random eyes and points;
where it fails it stays finer, and what still fails in the end is cut away.
Opaque = front faces of the finished near mesh of the cabin (in_pack.py what=geo), node body. Driver, steering wheel, levers and the outer skin do not count. Writes BUILD_DIR/car_in/hull.npz (v, i), used by in_pack.py. Usage: python in_hull.py"""
import json, subprocess, os, numpy as np
import in_lib as I
from in_lib import OUT, log
from in_see import EYE

STEP = .45; R = .10; SIDE = .010; TARGET = 2900; KEEP_OUT = .030; BEHIND = 1.035                          # degrees between two rays, radius of the eyes, distance of the test rays, triangles, nothing nearer than this to the eyes, how far behind the real surface the hull lies (share of the distance)


def ball(n, r, seed): g = np.random.default_rng(seed); d = g.normal(size=(n, 3)); d /= np.linalg.norm(d, axis=1, keepdims=True); return EYE + d * r * g.random((n, 1)) ** .25


def solid():
    """Front faces of the cabin as the game draws them, without anything that moves."""
    r = np.load(f"{OUT}/red_cabin.npz"); q = json.load(open(f"{OUT}/src_cabin.json")); node = np.array([o["node"] for o in q["objects"]]); k = (r["kind"] == "opaque") & (node[r["obj"]] == "body"); P, T = r["vp"], r["tri"][k]; g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); return I.Bvh(P, T), g


def front(S, o, d, far=None):
    """First front face along the rays -> distance (1e3 = none). Back faces are not drawn, so the ray goes on behind them."""
    b, g = S; out = np.full(len(d), 1e3); k = np.arange(len(d)); t0 = np.full(len(d), 1e-4)
    for _ in range(10):
        t, w, tr, _u = I.closest([b], o[k] + d[k] * t0[k, None], d[k], 1e-5, 30); h = w >= 0; k, t, tr = k[h], t[h], tr[h]; f = (g[tr] * d[k]).sum(1) < 0; out[k[f]] = t0[k[f]] + t[f]; t0[k] += t + 1e-5; k = k[~f]
        if not len(k): break
    return out


def blocked(S, eyes, q, depth=True):
    """For all points q and all eyes: does the ray through the point end on something opaque (depth: in front of the point or not more than 1 cm behind it)? -> [points] true if always"""
    ok = np.ones(len(q), bool)
    for e in eyes: k = np.flatnonzero(ok); d = q[k] - e; l = np.linalg.norm(d, axis=1); d /= np.maximum(l, 1e-9)[:, None]; ok[k[front(S, np.broadcast_to(e, d.shape), d) > (l + .010 if depth else 100)]] = False
    return ok


def around(p, e, r):
    """Points beside p, at right angles to the line of sight from e."""
    d = p - e; d /= np.linalg.norm(d, axis=1, keepdims=True); a = np.cross(d, np.where(np.abs(d[:, 2:3]) < .9, (0, 0, 1), (1, 0, 0))); a /= np.linalg.norm(a, axis=1, keepdims=True); b = np.cross(d, a); return [p + r * (np.cos(t) * a + np.sin(t) * b) for t in np.arange(0, 2 * np.pi, np.pi / 4)]


def smooth(t, ok, pin, ny, nx):
    """Distances inside the safe areas: a film stretched between the pinned points (the ones near the borders) that stays behind the real surface. The world is hidden there from everywhere, so the exact place does not matter, and a smooth net needs few triangles."""
    L0 = np.log(np.where(ok, t, 1)); L = L0.copy(); f = ok & ~pin; q = np.pad(ok, ((1, 1), (0, 0))); W = sum(np.where(x, 1.0, 0) for x in (q[2:], q[:-2], np.roll(ok, 1, 1), np.roll(ok, -1, 1))); W = np.maximum(W, 1)
    for _ in range(1500):
        z = np.pad(np.where(ok, L, 0), ((1, 1), (0, 0))); m = (z[2:] + z[:-2] + np.roll(z[1:-1], 1, 1) + np.roll(z[1:-1], -1, 1)) / W; L = np.where(f, np.maximum(m, L0), L)
    return np.exp(L)


def main():
    from scipy import ndimage as nd
    S = solid(); nx, ny = int(360 / STEP), int(180 / STEP); az, el = np.meshgrid((np.arange(nx) + .5) * STEP * np.pi / 180, (-90 + (np.arange(ny) + .5) * STEP) * np.pi / 180); d = np.stack([np.cos(el) * np.sin(az), np.cos(el) * np.cos(az), np.sin(el)], -1).reshape(-1, 3); o = np.broadcast_to(EYE, d.shape)
    t = front(S, o, d); have = (t < 100) & (t > KEEP_OUT + R); t = np.where(have, t * BEHIND, t); log("directions that end inside", "%.1f %%" % (100 * np.average(have, weights=np.cos(el).ravel())))
    eyes = np.concatenate([[EYE], ball(26, R, 1)]); wrap = lambda a, f: f(np.concatenate([a, a, a], 1))[:, nx:2 * nx]
    def safe(k, p):                                                                           # hidden from every eye, 10 mm around the point, too
        good = np.ones(len(k), bool)
        for e in eyes:
            z = np.flatnonzero(good); g = np.ones(len(z), bool)
            for n_, q in enumerate([p[k[z]]] + around(p[k[z]], e, SIDE)): y = np.flatnonzero(g); g[y] = blocked(S, [e], q[y], n_ == 0)
            good[z[~g]] = False
        return good
    p = EYE + d * t[:, None]; k = np.flatnonzero(have); ok = np.zeros(len(d), bool); ok[k[safe(k, p)]] = True; log("points of the net that hide safely", "%.1f %%" % (100 * np.average(ok, weights=np.cos(el).ravel()))); ok = ok.reshape(ny, nx); t = t.reshape(ny, nx); edge = lambda n: ok & (wrap(ok, lambda a: nd.distance_transform_edt(np.pad(a, 1, constant_values=True))[1:-1, 1:-1]) <= n)
    pin = edge(3.0); t1 = t.copy()
    for rnd in range(4):                                                                      # what fails on the film goes back to the real surface
        t1 = smooth(t, ok, pin, ny, nx); p = EYE + d * t1.reshape(-1, 1); k = np.flatnonzero((ok & ~pin).ravel()); g = safe(k, p); log("smooth net, round", rnd, "back to the surface", int((~g).sum()), "of", len(k)); f = np.zeros(ny * nx, bool); f[k[~g]] = True
        if not f.any(): break
        pin |= nd.binary_dilation(f.reshape(ny, nx), iterations=2) & ok
    t = t1.ravel(); p = EYE + d * t[:, None]; ok = ok.ravel(); n = np.arange(nx * ny).reshape(ny, nx); a, b, c, e_ = n[:-1], np.roll(n, -1, 1)[:-1], np.roll(n, -1, 1)[1:], n[1:]; T = np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, e_], -1).reshape(-1, 3)]); T = T[ok[T].all(1)]; log("net", len(T), "triangles")
    dr = f"{OUT}/red_hull"; os.makedirs(dr, exist_ok=True); rng = np.random.default_rng(5); V = p.astype("f4")

    def fails(T, V, seeds, n0=12, grow=.5):
        """Triangles that hide something they must not hide (random points, random eyes)."""
        q = V[T]; area = np.linalg.norm(np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]), axis=1) / 2; k = n0 + np.minimum((area / 1e-4 * grow).astype(int), 260); f = np.repeat(np.arange(len(T)), k); r = rng.random((len(f), 2)); s = r.sum(1) > 1; r[s] = 1 - r[s]; ed = rng.random(len(f)) < .4; r[ed, 1] = np.where(rng.random(int(ed.sum())) < .5, 0, 1 - r[ed, 0]); pt = q[f, 0] + (q[f, 1] - q[f, 0]) * r[:, :1] + (q[f, 2] - q[f, 0]) * r[:, 1:]; bad = np.zeros(len(T), bool)
        for e in np.concatenate([[EYE], ball(14, R, seeds)]):
            for n_, x in enumerate([pt] + around(pt, e, .005)[:: 2]): y = np.flatnonzero(~bad[f]); bad[f[y[~blocked(S, [e], x[y], n_ == 0)]]] = True
        return bad, area
    bad, _ = fails(T, V, 50, 1, 0); T = T[~bad]; log("fine net: triangles that fail alone", int(bad.sum())); u, i = np.unique(T, return_inverse=True); W = V[u]; i = i.reshape(-1, 3); W.tofile(dr + "/v.f32"); np.zeros((len(W), 5), "f4").tofile(dr + "/a.f32"); np.linalg.norm(W - EYE, axis=1).astype("f4").tofile(dr + "/t.f32"); i.astype("u4").tofile(dr + "/i.u32"); f = .003; dw = np.linalg.norm(W - EYE, axis=1); lv = [float(x) for x in np.geomspace(dw.max(), dw.min(), 9)]
    while True:
        json.dump(dict(attrs=5, weights=[0] * 5, levels=lv, groups=[dict(first=0, count=len(i) * 3, name="")]), open(dr + "/job.json", "w")); subprocess.run(["node", os.path.join(I.HERE, "in_reduce.mjs"), dr, str(f)], check=True, capture_output=True); m = np.fromfile(dr + "/o.u32", "u4").size // 3
        if m <= TARGET or f > .06: break
        f *= 1.15
    T = u[np.fromfile(dr + "/o.u32", "u4").reshape(-1, 3)]; log("simplified to", m, "tolerance %.1f mm at 1 m" % (f * 1e3)); LT = np.log(np.where(ok, t, 1)).reshape(ny, nx); OK = ok.reshape(ny, nx)

    def onto(q):
        """Same direction, but on the fine net -> (points, inside the safe area)"""
        r = q - EYE; r /= np.linalg.norm(r, axis=1, keepdims=True); x = np.degrees(np.arctan2(r[:, 0], r[:, 1])) % 360 / STEP - .5; y = np.clip((np.degrees(np.arcsin(r[:, 2])) + 90) / STEP - .5, 0, ny - 1.001); xi, yi = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - xi, y - yi; L, g = 0, np.ones(len(q), bool)
        for a in (0, 1):
            for b_ in (0, 1): w = (fy if a else 1 - fy) * (fx if b_ else 1 - fx); c = (yi + a, (xi + b_) % nx); L = L + w * LT[c]; g &= OK[c] | (w < .02)
        return EYE + r * np.exp(L)[:, None], g
    for rnd in range(9):
        # triangles that fail are cut in four, the new corners lie on the fine net again; small ones that still fail go away
        bad, area = fails(T, V, 100 + rnd, 16, .7); cut = bad & (area > 2e-4) & (rnd < 7); x = np.flatnonzero(cut); cut[x[np.argsort(-area[x])][max(0, (5900 - len(T)) // 3):]] = False; log("round", rnd, len(T), "triangles, fail", int(bad.sum()), "cut", int(cut.sum()))
        if not bad.any(): break
        x = T[cut]; n = len(x); m0 = len(V); T = T[~bad]
        if n:
            mid, g = onto(np.concatenate([(V[x[:, 0]] + V[x[:, 1]]) / 2, (V[x[:, 1]] + V[x[:, 2]]) / 2, (V[x[:, 2]] + V[x[:, 0]]) / 2]).astype("f8")); V = np.concatenate([V, mid.astype("f4")]); good = np.r_[np.ones(m0, bool), g]; ab, bc, ca = m0 + np.arange(n), m0 + n + np.arange(n), m0 + 2 * n + np.arange(n)
            new = np.concatenate([np.stack(v, 1) for v in ((x[:, 0], ab, ca), (ab, x[:, 1], bc), (ca, bc, x[:, 2]), (ab, bc, ca))]); T = np.concatenate([T, new[good[new].all(1)]])
    for rnd in range(8):
        bad, area = fails(T, V, 200 + rnd, 24, 1); log("last test", rnd, "fail", int(bad.sum()), "of", len(T)); T = T[~bad]
        if not bad.any(): break
    # how much of the picture does it hide, compared with the real thing?
    from in_see import cam
    u, i = np.unique(T, return_inverse=True); hb = I.Bvh(V[u], i.reshape(-1, 3)); CM = cam(); rng = np.random.default_rng(99)
    for name, turn, move, wide, n in (("film frame", 0, 0, 16 / 9, 400000), ("turned up to 13 degrees, head moved 5 cm, 21:9", 13, .05, 64 / 27, 6000000), ("turned up to 60 degrees", 60, .05, 16 / 9, 2000000)):
        X, Y = (rng.random(n) * 2 - 1) * CM[3] * wide, (rng.random(n) * 2 - 1) * CM[3]; ya, pi = CM[0] + np.radians(rng.uniform(-turn, turn, n)), CM[1] + np.radians(rng.uniform(-1, 1, n) * min(turn, 8)); fwd = np.stack([np.sin(ya) * np.cos(pi), np.cos(ya) * np.cos(pi), np.sin(pi)], 1); right = np.stack([np.cos(ya), -np.sin(ya), 0 * ya], 1); dd = fwd + X[:, None] * right + Y[:, None] * np.cross(right, fwd); dd /= np.linalg.norm(dd, axis=1, keepdims=True); oo = EYE + rng.uniform(-1, 1, (n, 3)) * move
        hd, hh, _t, _u = I.closest([hb], oo, dd, 1e-4, 30); hh = hh >= 0; real = front(S, oo, dd); log("%s: hull hides %.1f %%, the cabin %.1f %%; rays that end on the hull without anything opaque before it or within 1 cm behind it: %d of %d" % (name, 100 * hh.mean(), 100 * (real < 100).mean(), (hh & (real > hd + .010)).sum(), hh.sum()))
    np.savez(f"{OUT}/hull.npz", v=V[u].astype("f4"), i=i.reshape(-1, 3).astype("u4")); log("hull", len(T), "triangles", len(u), "points")


if __name__ == "__main__": main()
