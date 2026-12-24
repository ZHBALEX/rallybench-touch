"""Terrain beside the road and the water in its ditches -> public/assets/stage/land.pack in three steps:
   python land.py prep  ->  node land.mjs  ->  python land.py finish  ->  node ../lib/squeeze.mjs BUILD_DIR/road/land_raw.pack public/assets/stage/land.pack

Source are the three meshes of the film (sim/env_verge.npz: strips along both sides out to 13 m, env_mid.npz: grid of 55 cm out to 42 m, env_far.npz: 2.6 m out to 135 m), which overlap a little like roof tiles.
prep computes the normals of the full meshes and the masks as ground_mat.build_terrain does; land.mjs simplifies (points are only left out, never moved, so all levels share one vertex buffer);
finish cuts the result into the vertex format of docs/ASSETS.md. Neighbouring chunks share their border points in all levels, so there are no gaps."""
import sys, time
import numpy as np
from film import R, SIM, BUILD
from pack import write_pack, read_pack, oct_encode, snorm, unorm, interleave
BANDS = dict(verge=dict(bin=20.0, q=2048.0), mid=dict(bin=40.0, q=512.0), far=dict(bin=80.0, q=128.0))      # length of a chunk along s; grid of the stored positions in 1/m (equal for all chunks of a band)
SHOULDER = 1.71                           # the road mesh reaches so far beyond the edge of the tarmac, metres (mesh.py, columns)
MASKS = ("turf", "moss", "bare", "mud", "wet", "shoulder")          # shoulder: 1 at the border of the road mesh, 0 from .8 m on


def normals(v, f):
    """Blender's smooth normals: normals of the faces weighted with the angle at the corner."""
    p = v[f]; n = np.cross(p[:, 2] - p[:, 0], p[:, 3] - p[:, 1]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-20; n *= np.sign(n[:, 2:3]) + (n[:, 2:3] == 0); N = np.zeros((len(v), 3)); unit = lambda x: x / (np.linalg.norm(x, axis=-1, keepdims=True) + 1e-20)
    for i in range(4):
        w = np.arccos(np.clip((unit(p[:, (i + 1) % 4] - p[:, i]) * unit(p[:, i - 1] - p[:, i])).sum(-1), -1, 1))
        for a in range(3): N[:, a] += np.bincount(f[:, i], w * n[:, a], len(v))
    return unit(N)


def ends():
    """The planes across the road at the start and at the finish: (point, unit vector that points away from the stage). Behind them the game draws the stage once more as its mirror image (src/world/ends.ts)."""
    c, a = R.centre(np.array([0.0, R.L])), R.ahead(np.array([0.0, R.L])); return (c[0, :2], -a[0, :2]), (c[1, :2], a[1, :2])


def cut(v, N, t):
    """Cuts a mesh at both planes: triangles behind them go, points of the rest that lie behind move onto the plane, so that the mirror image joins without a gap. Normals on the plane lose the part across it: no crease in the light."""
    for c, a in ends():
        e = (v[:, :2] - c) @ a; t = t[(e[t] < -.03).any(1)]; on = e >= -.03; v[on, :2] -= e[on, None] * a; n = N[on]; n[:, :2] -= (n[:, :2] @ a)[:, None] * a; N[on] = n / np.linalg.norm(n, axis=1, keepdims=True)
    q = np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1); return v, N, t[q > 1e-6]


def prep():
    t0 = time.time(); A, meta = {}, {}
    for b, o in BANDS.items():
        z = np.load(f"{SIM}/env_{b}.npz"); v, f, s, d, op = z["v"].astype(np.float64), z["f"], z["s"], z["d"], z["open"]; N = normals(v, f)
        far = dict(turf=np.clip((op - .45) * 2, 0, .75), moss=np.clip(.80 - .5 * op, 0, 1)); m = np.stack([z[k] / np.float32(255) if k in z.files else far.get(k, 0 * op) for k in MASKS], 1)
        if b == "verge": over = np.abs(d) - np.where(d < 0, R.edge(s, -1), R.edge(s, 1)); m[:, 5] = np.clip(1 - (over - SHOULDER) / .8, 0, 1)          # the gravel of the shoulder runs out raggedly into the land: the road mesh ends in a line, and no plant hides it in the open views of the game
        if b == "mid": f = f[(np.abs(d)[f] > 12.95).any(1)]                                                      # the rest lies hidden below the finer mesh
        if b == "far": f = f[(np.abs(d)[f] > 41.5).any(1)]
        # triangles over the line where the nearest point of the road jumps (inside of bends) get the stage coordinates of their first corner's side
        t = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]); up = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])[:, 2]; t[up < 0] = t[up < 0][:, [0, 2, 1]]; before = len(t); v, N, t = cut(v, N, t); print(b, before - len(t), "triangles behind the ends taken away")
        lim = dict(verge=4.0, mid=6.0, far=22.0)[b]; ts, td = s[t], d[t]; jump = (np.ptp(ts, axis=1) > lim) | (np.sign(td).min(1) != np.sign(td).max(1)); print(b, len(v), "points", len(t), "triangles", int(jump.sum()), "across a jump of s", round(time.time() - t0, 1), "s")
        A.update({f"{b}_pos": v.astype(np.float32), f"{b}_nrm": N.astype(np.float32), f"{b}_mask": m.astype(np.float32), f"{b}_sd": np.stack([s, d], 1).astype(np.float32), f"{b}_tri": t.astype(np.uint32)}); meta[b] = dict(bin=o["bin"], jump=lim)
    print("written", write_pack(f"{BUILD}/land_bands.pack", meta, A) // 1000000, "MB")


def finish():
    _, A = read_pack(f"{BUILD}/land_bands.pack"); meta, L = read_pack(f"{BUILD}/land_lods.pack"); vb, ib, ch, base, at = [], [], [], 0, 0
    names = list(BANDS); stat = {b: np.zeros(4, int) for b in names}
    for row, sc in zip(L["chunks"].astype(np.int64), L["sd0"]):
        band, v0, vn, *lods = row; b = names[band]; q = BANDS[b]["q"]; ids = L["vid"][v0:v0 + vn]; p = A[f"{b}_pos"][ids].astype(np.float64); sd = L["vsd"][v0:v0 + vn].astype(np.float64); lo, hi = p.min(0), p.max(0); o = np.round((lo + hi) / 2 * q) / q; i = np.round((p - o) * q); assert np.abs(i).max() < 32767, (b, np.abs(i).max())
        n, m = A[f"{b}_nrm"][ids], A[f"{b}_mask"][ids]; s0, s1 = sd[:, 0].min(), max(sd[:, 0].max(), sd[:, 0].min() + .01)
        vb.append(interleave(np.concatenate([i, 0 * i[:, :1]], 1).astype(np.int16), snorm(oct_encode(n), 8), unorm(m, 8), unorm((sd[:, 0] - s0) / (s1 - s0), 16), snorm(sd[:, 1] / 160, 16))); c = [*o, 32767 / q, *lo, *hi]
        for k in range(3): first, count = lods[2 * k:2 * k + 2]; ib.append(L["ib"][first:first + count].astype(np.uint32) + np.uint32(base)); c += [at, count]; at += count; stat[b][k] += count // 3
        stat[b][3] += vn; ch.append(c + [s0, s1, band, 0]); base += vn
    w = np.load(f"{SIM}/env_ditch.npz"); v = w["v"].astype(np.float64); s = w["s"].astype(np.float64); f = w["f"]; d = ((v[:, :2] - R.centre(s)[:, :2]) * R.right(s)).sum(1); t = np.concatenate([f[:, [0, 1, 2]], f[:, [0, 2, 3]]]); up = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]])[:, 2]; t[up < 0] = t[up < 0][:, [0, 2, 1]]
    t = t[np.argsort(s[t[:, 0]], kind="stable")]; wv = np.concatenate([v, w["depth"][:, None], s[:, None], d[:, None]], 1).astype(np.float32); cells = np.searchsorted(s[t[:, 0]], np.arange(0, R.L + 20, 20.0)) * 3
    vb, ib = np.concatenate(vb), np.concatenate(ib).astype(np.uint32); mt = dict(bands=names, bandColumn=18, masks=list(MASKS), dScale=160, lodUntil=dict(verge=[25, 60], mid=[70, 140], far=[160, 320]), water=dict(cell=20.0, first=[int(x) for x in cells]), stats={b: dict(tris=[int(x) for x in v[:3]], verts=int(v[3])) for b, v in stat.items()})
    size = write_pack(f"{BUILD}/land_raw.pack", mt, dict(vb=vb, ib=ib, chunks=np.array(ch, np.float32), water_vb=wv.view(np.uint8).reshape(len(wv), -1).view(np.float32), water_ib=t.astype(np.uint32).ravel()), dict(vb="vertex", ib="index", water_vb="vertex", water_ib="index"))
    print(len(ch), "chunks", len(vb), "points", {b: v.tolist() for b, v in stat.items()}, "water", len(wv), len(t), "raw", round(size / 1e6, 1), "MB")


if __name__ == "__main__": dict(prep=prep, finish=finish)[sys.argv[1]]()
