"""Mesh and masks of the road -> BUILD_DIR/road/road_raw.pack (squeeze.mjs makes public/assets/stage/road.pack of it).
   FILM_DIR=... BUILD_DIR=... python pipeline/road/mesh.py

The film builds the road for the piece that a shot can see. Here the whole stage is built once with the same functions (road_mat.shape, mask, bites, route.surface) and the same mesh points as in the
cockpit shot: a row every 12 cm, 101 columns, fixed in the lane and following the broken edge outside of it. Puddles, repairs and dirt are interpolated between these points, so equal points mean equal puddles.
80 steps make a chunk (9.6 m; the last one is a little longer). All chunks share four index lists; first and last row are always complete, so that any two levels of detail fit together without a gap."""
import time
import numpy as np
from film import R, RM, SIM, BUILD, STAGE
from pack import write_pack, oct_encode, snorm, unorm, interleave
DS, STEPS, Q = .12, 80, 4096.0            # Q = grid of the stored positions, 1/4096 m; chunk origins lie on it too, so that shared points of two chunks come out equal
WATER, DIST = .08, 4.0                    # ranges of the stored water level and distances, metres
round_to = lambda a, k: np.clip(np.round(a.astype(np.float64) / k) * k, -32767, 32767).astype(np.int16)          # digits that nobody can see cost 2 MB: normals keep 11 bits, the water level .04 mm, distances 1 mm


def columns():
    """Offsets of the film for long stretches: lane 0 .. 1.76 m, five in between, then around the edge."""
    lane = np.linspace(0, 1.76, 18); eo = np.concatenate([np.arange(-.22, -.05, .055), np.arange(-.05, .075, .02), np.arange(.09, .30, .055), np.arange(.33, .80, .09), np.arange(.87, 1.72, .14)]); return lane, eo


def grid(s):
    lane, eo = columns(); D = []
    for sd in (-1, 1): we = R.edge(s, sd)[:, None]; u = np.linspace(0, 1, 7)[1:-1]; x = np.concatenate([np.repeat(lane[None], len(s), 0), 1.76 + (we + eo[0] - 1.76) * u, we + eo], 1); D.append(sd * (x[:, ::-1] if sd < 0 else x[:, 1:]))
    d = np.concatenate(D, 1); return np.repeat(s[:, None], d.shape[1], 1), d


def vertex_normals(V):
    """Like Blender: normals of the quads, weighted with the angle at the corner. V (rows, cols, 3)."""
    a, b, c, d = V[:-1, :-1], V[:-1, 1:], V[1:, 1:], V[1:, :-1]; n = np.cross(c - a, d - b); n /= np.linalg.norm(n, axis=-1, keepdims=True); N = np.zeros_like(V); unit = lambda x: x / np.linalg.norm(x, axis=-1, keepdims=True)
    def corner(p, q, r): return np.arccos(np.clip((unit(q - p) * unit(r - p)).sum(-1), -1, 1))[..., None]
    N[:-1, :-1] += n * corner(a, b, d); N[:-1, 1:] += n * corner(b, c, a); N[1:, 1:] += n * corner(c, d, b); N[1:, :-1] += n * corner(d, a, c); return unit(N)


def lod_columns(k):
    """Columns that each level keeps. The middle of the grid is d = 0; the edge of the tarmac keeps more than the lane."""
    lane, eo = columns(); half = len(lane) + 5 + len(eo); e0 = len(lane) + 5                              # columns of one side, counted from the middle
    keep = [np.arange(half), np.unique(np.concatenate([np.arange(0, 18, 2), [17, 20], e0 + np.array([0, 2, 4, 6, 8, 10, 12, 14, 17, 20, 23, 25, 27])])), np.unique(np.concatenate([np.arange(0, 18, 4), [17], e0 + np.array([2, 6, 10, 14, 20, 27])])), np.unique(np.array([0, 8, 17, e0 + 4, e0 + 10, e0 + 18, e0 + 27]))][k]
    return np.unique(np.concatenate([half - 1 - keep, half - 1 + keep]))


def lod_indices(rows, cols, k):
    """Triangles of one level: every 2^k-th row, the columns above; the strips at both ends join the complete border rows to the coarse ones inside."""
    step, C, full, out = 1 << k, lod_columns(k), np.arange(cols), []; at = lambda r, c: r * cols + c
    def zip_rows(r0, c0, r1, c1):
        i = j = 0; tri = []
        while i < len(c0) - 1 or j < len(c1) - 1:
            if j == len(c1) - 1 or (i < len(c0) - 1 and c0[i + 1] <= c1[j + 1]): tri.append((at(r0, c0[i]), at(r0, c0[i + 1]), at(r1, c1[j]))); i += 1
            else: tri.append((at(r0, c0[i]), at(r1, c1[j + 1]), at(r1, c1[j]))); j += 1
        return tri
    rr = list(range(0, rows, step)); band = 12                                                                # bands of 12 columns: the points of a row are still in the cache of the graphics card when the next row needs them
    if k == 0:
        for b in range(0, cols - 1, band):
            for r in range(rows - 1):
                for c in range(b, min(b + band, cols - 1)): out += [(at(r, c), at(r, c + 1), at(r + 1, c + 1)), (at(r, c), at(r + 1, c + 1), at(r + 1, c))]
        return np.array(out)
    out += zip_rows(0, full, rr[1], C)
    for b in range(0, len(C) - 1, band):
        for p, q in zip(rr[1:-2], rr[2:-1]):
            for c, e in zip(C[b:b + band], C[b + 1:b + band + 1]): out += [(at(p, c), at(p, e), at(q, e)), (at(p, c), at(q, e), at(q, c))]
    return np.array(out + zip_rows(rr[-2], C, rows - 1, full))


def build():
    t0 = time.time(); n = int(R.L // (DS * STEPS)); s = np.arange(n * STEPS + 1) * DS; s[-STEPS - 1:] = np.linspace(s[-STEPS - 1], R.L, STEPS + 1); S, D = grid(s); rows, cols = S.shape; ter = RM.Terrain(0, R.L)
    z = np.empty(S.shape); f = {k: np.empty(S.shape) for k in ("over", "patch", "dirt", "water")}
    for i in range(0, rows, 2000):
        c = slice(i, i + 2000); h, _ = RM.shape(S[c].ravel(), D[c].ravel(), ter); z[c] = h.reshape(-1, cols); q = R.surface(S[c], D[c])
        for k in f: f[k][c] = q[k]
        f["over"][c] += RM.bites(S[c], np.sign(D[c])) * R.sst(-.45, -.10, q["over"])
    m = RM.mask(S, D, f); r = np.load(f"{SIM}/run.npz"); line = np.interp(s, r["s"], r["d"]); V = np.concatenate([R.xy(S.ravel(), D.ravel()).reshape(rows, cols, 2), z[..., None]], -1); N = vertex_normals(V); print(f"{rows} x {cols} points, {time.time() - t0:.1f} s")
    hd = np.mod(R.heading(s) + np.pi, 2 * np.pi) - np.pi; wide = lambda v: np.repeat(np.asarray(v)[:, None], cols, 1)
    vb, ch = [], []
    for i in range(n):
        k = slice(i * STEPS, (i + 1) * STEPS + 1); v = V[k].reshape(-1, 3); lo, hi = v.min(0), v.max(0); o = np.round((lo + hi) / 2 * Q) / Q; p = np.round((v - o) * Q); assert np.abs(p).max() < 32767; g = lambda a: a[k].reshape(-1)
        vb.append(interleave(np.concatenate([p, 0 * p[:, :1]], 1).astype(np.int16), round_to(snorm(oct_encode(N[k].reshape(-1, 3)), 16), 32), np.stack([np.round(g(D) * Q) / Q, g(S)], 1).astype(np.float32), np.stack([round_to(snorm(g(f["water"]) / WATER, 16), 16), round_to(snorm(g(f["over"]) / DIST, 16), 8), round_to(snorm(g(f["patch"]) / DIST, 16), 8), snorm(g(wide(line)) / DIST, 16)], 1),
                              np.stack([unorm(g(a), 8) for a in (f["dirt"], m["sev"], m["ndl"], m["moss"], m["fat"], 0 * S)], 1), snorm(g(wide(hd)) / np.pi, 16)))
        ch.append([*o, s[i * STEPS], s[(i + 1) * STEPS], np.linalg.norm(v - o, axis=1).max(), 0, 0])
    lods, ib, at = [], [], 0
    for k, until in enumerate((55, 110, 220, 1e4)): t = lod_indices(STEPS + 1, cols, k); ib.append(t.ravel()); lods.append(dict(first=at, count=int(t.size), tris=len(t), until=until)); at += t.size
    meta = dict(rows=STEPS + 1, cols=cols, chunk=DS * STEPS, scale=32767 / Q, waterMax=WATER, distMax=DIST, lods=lods, length=R.L, note="water is snorm16: level of the water minus height of the ground, also below zero")
    vb = np.concatenate(vb); size = write_pack(f"{BUILD}/road_raw.pack", meta, dict(vb=vb, ib=np.concatenate(ib).astype(np.uint16), chunks=np.array(ch, np.float32)), dict(vb="vertex", ib="index"))
    np.savez(f"{BUILD}/mesh.npz", s=s, S=S.astype(np.float32), D=D.astype(np.float32), z=z.astype(np.float32), **{k: v.astype(np.float32) for k, v in f.items()}, **{k: v.astype(np.float32) for k, v in m.items()})
    print(f"{n} chunks, {len(vb)} points, triangles per level {[q['tris'] for q in lods]}, raw {size / 1e6:.1f} MB, heading {hd.min():.2f}..{hd.max():.2f}, {time.time() - t0:.1f} s")


if __name__ == "__main__": build()
