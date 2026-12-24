"""Results of bake_ground.py and bake_floor.py -> picture of the game: strips of the (s, d) plane under each other, square root of (light / light of an open plate); and the coarse layer for the land further out, on the grid of the light volume.
   BUILD_DIR=... python pipeline/light/fit_ground.py tag=raw out=ground_fit.npz [use=13] [blur=0]     use = half width in metres that the game reads (the rest is margin for the small levels), blur = radius of a smoothing in texels"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path[:0] = [HERE, os.path.join(HERE, "..", "lib")]
import numpy as np
from pack import read_pack
from grid import Grid, Normal


JOINT = 13.3                                                                                            # |d| in metres where the two meshes of the film's land meet


def gauss(a, r):
    """Smoothing of rows and columns with a small bell curve, edges repeated."""
    n = int(np.ceil(r * 2.5)); k = np.exp(-.5 * (np.arange(-n, n + 1) / r) ** 2); k /= k.sum()
    for ax in (0, 1): p = [(0, 0)] * 3; p[ax] = (n, n); b = np.pad(a, p, mode="edge"); a = sum(w * np.take(b, np.arange(i, i + a.shape[ax]), ax) for i, w in enumerate(k))
    return a


def floor(p, smooth):
    """Light on the ground at the nodes (s, d) of the volume, least squares as in fit_volume.py. Two halves of the places show the noise."""
    z = np.load(p); s, d, L = z["s"], z["d"], z["L"].astype(np.float32); G = Grid(H=2); f = Normal(G, 3), Normal(G, 3)
    for i, a in enumerate(range(0, len(s), 1 << 20)): q = slice(a, a + (1 << 20)); k = L[q].max(1) > 1e-5; f[i % 2].add(s[q][k], d[q][k], np.zeros(int(k.sum())), L[q][k])
    a, b = (x.solve(smooth).reshape(G.shape + (3,))[:, :, 0] for x in f); k = np.abs(G.d) < 60; print("light on the land:", len(s), "places, noise / mean", float(np.sqrt((((a - b) / 2)[:, k] ** 2).mean()) / a[:, k].mean())); f[0].A += f[1].A; f[0].B += f[1].B; return np.maximum(f[0].solve(smooth).reshape(G.shape + (3,))[:, :, 0], 0)


if __name__ == "__main__":
    o = dict(x.split("=", 1) for x in sys.argv[1:] if "=" in x); B = os.path.join(os.environ["BUILD_DIR"], "light"); up = np.array(read_pack(os.path.join(HERE, "../../public/assets/sky/sky.pack"))[0]["openUp"])
    z = np.load(f"{B}/ground_{o.get('tag', 'raw')}.npz"); L, texel, half = z["L"].astype(np.float32), float(z["texel"]), float(z["half"]); bad = ~np.isfinite(L).all(-1) | (L.max(-1) < 1e-5); print("black texels", float(bad.mean()))
    bad[:, np.abs(np.abs((np.arange(L.shape[1]) + .5) * texel - half) - JOINT) < texel / 2] = True          # one row on both sides lies below the edge of the finer mesh
    if bad.any(): W = gauss((~bad)[..., None].astype(np.float32), 1.5); M = gauss(np.where(bad[..., None], 0, L), 1.5) / np.maximum(W, 1e-6); L = np.where(bad[..., None], M, L)       # under a stone or in a trunk: from the neighbours
    if float(o.get("blur", 0)): L = gauss(L, float(o["blur"]))
    q = np.sqrt(np.maximum(L / up, 0)); print("largest ratio", float((L / up).max()), "share above 1:", float((q > 1).any(-1).mean())); ns, nd = q.shape[:2]; W = int(o.get("width", 4096 if texel < .2 else 2048)); pad = 16; n = W - 2 * pad; strips = -(-ns // n); Q = np.empty((strips * nd, W, 3), np.float32)
    for k in range(strips): i = np.clip(np.arange(k * n - pad, k * n - pad + W), 0, ns - 1); Q[k * nd:(k + 1) * nd] = q[i].transpose(1, 0, 2)                                                  # columns = s, rows = d from left to right
    assert W % 4 == 0 and Q.shape[0] % 4 == 0; m = dict(length=n * texel, texel=texel, pad=pad, rows=nd, strips=strips, half=half, use=float(o.get("use", min(13, half))), layout="strip k = floor(s / length), column = (s - k length) / texel + pad, row = k rows + (d + half) / texel")
    np.savez(f"{B}/{o.get('out', 'ground_fit.npz')}", q=Q.astype(np.float32), meta=json.dumps(m), floor=floor(f"{B}/floor.npz", float(o.get("smooth", .1))).astype(np.float32)); print(Q.shape, m)
