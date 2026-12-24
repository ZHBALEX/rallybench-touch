"""Runs in Blender. Measures what a car would hit of every tree, stump, log and stone of the film's plant library: build/stage/solids_shapes.json, used by solids.py.

    blender -b --python pipeline/stage/measure.py

variant -> list of upright cylinders (x, y, radius, top) in the space of the plant at scale 1. Trees: the trunk between 0.35 and 0.9 m above the ground. Stones, stumps, logs: one or more circles that fill the outline
of everything between 0.12 and 0.8 m (or up to the top of the thing), so that the car neither stops in the air nor drives into the stone."""
import json, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from film import BUILD, FILM
import bpy, numpy as np
import side_plan as PL

with bpy.data.libraries.load(os.path.join(FILM, "assets", "veg.blend"), link=False) as (src, dst): dst.collections = ["VEG_LIB"]
have = {o.name.split(".")[0]: o for o in dst.collections[0].objects}


def mesh_of(name):
    """Finest version of a plant: vertices, vertex groups that hang together, material name of every vertex."""
    o = have.get(name + "_hi") or have.get(name + "_mid"); me = o.data; V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", V); V = V.reshape(-1, 3).astype(float); E = np.empty(len(me.edges) * 2, np.int32); me.edges.foreach_get("vertices", E); E = E.reshape(-1, 2)
    g = np.arange(len(V))
    for _ in range(200):                                                                      # smallest number spreads along the edges
        a = np.minimum(g[E[:, 0]], g[E[:, 1]]); h = g.copy(); np.minimum.at(h, E[:, 0], a); np.minimum.at(h, E[:, 1], a); h = h[h]
        if (h == g).all(): break
        g = h
    return V, g


def hull(P):
    P = P[np.lexsort((P[:, 1], P[:, 0]))]; half = lambda Q: [h for h in _chain(Q)]
    a, b = half(P), half(P[::-1]); return np.array(a[:-1] + b[:-1])


def _chain(Q):
    h = []
    for p in Q:
        while len(h) > 1 and (h[-1][0] - h[-2][0]) * (p[1] - h[-2][1]) - (h[-1][1] - h[-2][1]) * (p[0] - h[-2][0]) <= 0: h.pop()
        h.append(p)
    return h


def outline(P, n=48):
    """Distance of the outline from its middle for n directions."""
    H = hull(P); x, y = H.T; x2, y2 = np.roll(x, -1), np.roll(y, -1); w = x * y2 - x2 * y; A = w.sum() / 2; c = np.array([((x + x2) * w).sum(), ((y + y2) * w).sum()]) / (6 * A); return H, c, A


def circles(P, top):
    """One circle for a round outline, a row of them for a long one."""
    H, c, A = outline(P); e, U = np.linalg.eigh(np.cov((H - c).T)); long, short = U[:, 1], U[:, 0]; a, b = np.ptp(H @ long) / 2, np.ptp(H @ short) / 2; mid = c + long * ((H @ long).max() + (H @ long).min() - 2 * c @ long) / 2
    if a < 1.35 * b: return [(*c, math.sqrt(A / math.pi), top)]
    n = max(2, min(9, int(math.ceil((a - b) / (.8 * b))) + 1)); out = []
    for t in np.linspace(-(a - b * .95), a - b * .95, n): q = (P - mid) @ long; k = np.abs(q - t) < b * .6; w = (P[k] - mid) @ short if k.any() else np.zeros(1); m = (w.max() + w.min()) / 2; r = max(np.ptp(w) / 2, .35 * b); p = mid + long * t + short * m; out.append((*p, r, top))
    return out


out = {}
for kind in ("spruce_edge", "spruce_deep", "pine", "birch", "young_spruce", "small_birch", "rowan", "shrub", "stump", "log", "root_plate", "boulder"):
    for name in PL.CLASSES[kind]:
        V, g = mesh_of(name); top = float(V[:, 2].max())
        if kind in ("spruce_edge", "spruce_deep", "pine", "birch"):
            # the trunk = the piece that reaches from below 0.35 m to the greatest height
            lo, hi = np.full(len(V), 1e9), np.full(len(V), -1e9); np.minimum.at(lo, g, V[:, 2]); np.maximum.at(hi, g, V[:, 2]); k = np.argmax(np.where(lo < .35, hi - lo, -1)); T = V[g == k]; ring = T[(T[:, 2] > .3) & (T[:, 2] < 1.1)]
            if len(ring) < 6: ring = T[np.argsort(np.abs(T[:, 2] - .7))[:24]]
            _, c, A = outline(ring[:, :2]); r = math.sqrt(A / math.pi); out[name] = [(float(c[0]), float(c[1]), float(r), top)]; n = np.hypot(*(ring[:, :2] - c).T); print(f"{name:18s}height {top:5.1f}  trunk radius {r * 100:5.1f} cm  ({r / top:.4f} of the height; vertices {n.min() * 100:.1f} … {n.max() * 100:.1f})")
        elif kind in ("young_spruce", "small_birch", "rowan", "shrub"): R_ = np.percentile(np.hypot(V[:, 0], V[:, 1]), 90); out[name] = [(0.0, 0.0, float(.5 * R_), top)]
        else:
            h = min(.8, top); k = (V[:, 2] > min(.12, .3 * h)) & (V[:, 2] < h + 1e-3); P = V[k][:, :2]; q = circles(P, top); out[name] = [tuple(float(x) for x in c) for c in q]; print(f"{name:18s}height {top:5.2f}  {len(q)} circles, radius {min(c[2] for c in q):.2f} … {max(c[2] for c in q):.2f} m, outline {np.ptp(P[:, 0]):.2f} x {np.ptp(P[:, 1]):.2f} m")
json.dump({k: [[round(x, 4) for x in c] for c in v] for k, v in out.items()}, open(os.path.join(BUILD, "solids_shapes.json"), "w"))
