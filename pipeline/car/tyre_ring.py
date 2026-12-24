"""Closes the tyres. The floors of many grooves were thrown away with the triangles that no camera of the film saw, so the road shone through the tread. A dark ring lies 1 to 2 mm under the floors and behind the shoulders.
Every piece of it takes colour and light from the nearest floor that is left, one texel for the whole piece.

    python pipeline/car/tyre_ring.py <folder with the unpacked exterior.pack: ib.u32 pos.f32 vb.u8 meta.json> <folder for the new one> <out.raw.pack>        then squeeze.mjs, then hurt.py (it counts on the number of points)"""
import json, os, sys
import numpy as np
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../lib")); import pack as PK
src, dst, out = sys.argv[1:4]; head = json.load(open(src + "/meta.json")); m = head.get("meta", head); P = np.fromfile(src + "/pos.f32", "<f4").reshape(-1, 3); T = np.fromfile(src + "/ib.u32", "<u4").reshape(-1, 3).astype(np.int64); V = np.fromfile(src + "/vb.u8", np.uint8).reshape(-1, 20)
# half of the section: distance from the middle, radius
HALF = [(0, .3139), (.030, .3136), (.055, .3125), (.070, .3090), (.080, .3025), (.088, .2935), (.0935, .284), (.0965, .272)]
def section(n): h = HALF if n == "near" else [HALF[i] for i in (0, 3, 5, 7)]; return np.array([(-x, r) for x, r in h[:0:-1]] + h)
node = lambda n: next(x for x in m["nodes"] if x["name"] == n)
news, more, base = [], {}, len(P)
for name in ("wheel_fl", "wheel_fr"):
    N = node(name); c = np.array(N["pivot"]); lo, size = np.array(N["lo"]), np.array(N["size"])
    for d in N["draws"]:
        near = d["lod"] == 0; t = T[d["first"] // 3:(d["first"] + d["count"]) // 3]; q = P[t] - c; g = q.mean(1); r = np.hypot(g[:, 1], g[:, 2]); n = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); area = np.linalg.norm(n, axis=1); n /= np.maximum(area, 1e-15)[:, None]; up = (n[:, 1] * g[:, 1] + n[:, 2] * g[:, 2]) / r
        k = np.nonzero((r > .262) & (r < np.interp(np.abs(g[:, 0]), *np.array(HALF).T) + .0045) & (area > 4e-6) & ((up > .5) | (np.abs(n[:, 0]) > .5)))[0]; tree = cKDTree(np.c_[g[k], n[k] * .02])
        S, turns = section("near" if near else "far"), 48 if near else 24; a = np.arange(turns + 1) / turns * 2 * np.pi; at = lambda s, w: np.array([S[s][0], S[s][1] * np.cos(a[w]), S[s][1] * np.sin(a[w])])
        for s in range(len(S) - 1):
            e = S[s + 1] - S[s]; e = np.array([-e[1], e[0]]) / np.hypot(*e)                # outwards in the section
            for w in range(turns):
                Q = np.array([at(s, w), at(s + 1, w), at(s + 1, w + 1), at(s, w + 1)]); nn = np.array([[e[0], e[1] * np.cos(a[z]), e[1] * np.sin(a[z])] for z in (w, w, w + 1, w + 1)]); mid, mn = Q.mean(0), nn.mean(0); tri = t[k[tree.query(np.r_[mid, mn / np.linalg.norm(mn) * .02])[1]]]; v = np.repeat(V[tri[:1]], 4, 0)
                uv = np.round(V[tri][:, 16:20].copy().view("<u2").astype(np.float64).mean(0)); v[:, 0:6] = np.round(np.clip((Q + c - lo) / size, 0, 1) * 65535).astype("<u2").view(np.uint8).reshape(4, 6); v[:, 8:12] = np.round(np.clip(PK.oct_encode(nn), -1, 1) * 32767).astype("<i2").view(np.uint8).reshape(4, 4); v[:, 16:20] = np.tile(uv.astype("<u2"), (4, 1)).view(np.uint8).reshape(4, 4)
                f = base + 4 * len(news); news.append(v); ab = np.cross(Q[1] - Q[0], Q[2] - Q[0]) @ mn > 0; more.setdefault((d["first"], d["count"]), []).extend([[f, f + 1, f + 2], [f, f + 2, f + 3]] if ab else [[f, f + 2, f + 1], [f, f + 3, f + 2]])
# the ring stands behind the triangles of its wheel, everything after it moves back
spans = sorted({(x["first"], x["count"]) for n in m["nodes"] for x in n["draws"]}); I, new = [], {}; first = 0
for a, b in spans:
    assert a == sum(c for q, c in spans if q < a), "the draws must follow each other"; add = np.array(more.get((a, b), []), np.int64).reshape(-1, 3); I += [T[a // 3:(a + b) // 3], add]; new[a, b] = (first, b + 3 * len(add)); first += b + 3 * len(add)
assert sum(c for _, c in spans) == 3 * len(T)
for n in m["nodes"]:
    for x in n["draws"]: x["first"], x["count"] = new[x["first"], x["count"]]
I = np.concatenate(I).astype("<u4"); vb = np.concatenate([V, *news]); q = np.concatenate(news)[:, 0:6].copy().view("<u2").astype(np.float64) / 65535
pos = P; k = 0
for name in ("wheel_fl", "wheel_fr"):
    N = node(name); cnt = 4 * sum((14 * 48, 6 * 24)); pos = np.concatenate([pos, (q[k:k + cnt] * np.array(N["size"]) + np.array(N["lo"])).astype("<f4")]); k += cnt
assert k == len(q) and len(pos) == len(vb); os.makedirs(dst, exist_ok=True); I.tofile(dst + "/ib.u32"); pos.astype("<f4").tofile(dst + "/pos.f32"); vb.tofile(dst + "/vb.u8"); json.dump(head, open(dst + "/meta.json", "w"))
PK.write_pack(out, m, dict(vb=vb, ib=I.reshape(-1)), dict(vb="vertex", ib="index")); print("points", len(P), "+", len(q), "triangles", len(T), "+", len(I) - len(T))
