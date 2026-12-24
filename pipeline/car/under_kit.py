"""Kit of the scripts under_*.py: makes pieces of surface ("charts") that have a flat picture in metres each, for near and far at once. Runs in Blender's Python (numpy, mathutils).

A chart is a list of points P with their place st in the flat picture (seen from outside: s to the right, t up), triangles T0 (near) and T1 (far). Everything that is made by one call is one object: normals run smoothly over its charts.
Marks are details that are only painted (holes, welds, seams): they are given by points in space and kept by their place in the picture. look: how dirty and worn a thing is; skin=1: a crash bends it like the bodywork beside it instead of keeping it behind; 2: the same without creases."""
import math
from contextlib import contextmanager
import numpy as np
from mathutils import Vector
from mathutils.geometry import delaunay_2d_cdt

MIRROR = np.diag([-1.0, 1, 1, 1])


def unit(v): v = np.asarray(v, float); return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-20)
def shift(x, y=0.0, z=0.0): M = np.eye(4); M[:3, 3] = (x, y, z); return M


def frame(o, x, z):
    """Matrix of a place: origin o, its z axis along z, its x axis as near to x as possible."""
    z = unit(z); x = np.asarray(x, float); x = unit(x - z * np.dot(x, z)); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = x, np.cross(z, x), z, o; return M


def turn(axis, degrees, o=(0, 0, 0)):
    a = math.radians(degrees); x, y, z = unit(axis); c, s = math.cos(a), math.sin(a); R = np.array([[c + x * x * (1 - c), x * y * (1 - c) - z * s, x * z * (1 - c) + y * s], [y * x * (1 - c) + z * s, c + y * y * (1 - c), y * z * (1 - c) - x * s], [z * x * (1 - c) - y * s, z * y * (1 - c) + x * s, c + z * z * (1 - c)]]); M = np.eye(4); M[:3, :3] = R; o = np.asarray(o, float); M[:3, 3] = o - R @ o; return M


def curve(points, step=.05, bend=16.0, fine=.003):
    """Smooth line through the points; a new point after `step` metres or `bend` degrees."""
    p = np.asarray(points, float)
    if len(p) > 2:
        q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); out = []
        for i in range(1, len(q) - 2):
            a, b, c, d = q[i - 1:i + 3]; t0 = 0; t1 = t0 + max(np.linalg.norm(b - a), 1e-6) ** .5; t2 = t1 + max(np.linalg.norm(c - b), 1e-6) ** .5; t3 = t2 + max(np.linalg.norm(d - c), 1e-6) ** .5; t = np.linspace(t1, t2, max(2, int(np.linalg.norm(c - b) / fine)), endpoint=False)[:, None]
            A = (t1 - t) / (t1 - t0) * a + (t - t0) / (t1 - t0) * b; B = (t2 - t) / (t2 - t1) * b + (t - t1) / (t2 - t1) * c; C = (t3 - t) / (t3 - t2) * c + (t - t2) / (t3 - t2) * d; A, B = (t2 - t) / (t2 - t0) * A + (t - t0) / (t2 - t0) * B, (t3 - t) / (t3 - t1) * B + (t - t1) / (t3 - t1) * C; out.append((t2 - t) / (t2 - t1) * A + (t - t1) / (t2 - t1) * B)
        p = np.vstack(out + [p[-1:]])
    return thin(p, step, bend)


def thin(p, step, bend):
    """Leaves out points of a fine line where it is straight."""
    d = np.diff(p, axis=0); l = np.linalg.norm(d, axis=1); u = unit(d); keep, at, a = [0], 0.0, 0
    for i in range(1, len(p) - 1):
        at += l[i - 1]
        if at + l[i] > step or np.degrees(np.arccos(np.clip(np.dot(u[a], u[i]), -1, 1))) > bend: keep.append(i); at, a = 0.0, i
    return split(p[keep + [len(p) - 1]], step)


def split(p, step):
    """No piece of the line longer than step."""
    out = [p[0]]
    for a, b in zip(p[:-1], p[1:]): n = max(1, math.ceil(np.linalg.norm(b - a) / step - 1e-6)); out += [a + (b - a) * k / n for k in range(1, n + 1)]
    return np.array(out)


def bent(points, r, seg=4):
    """Straight pieces joined by round bends of radius r (a pipe, or the profile of a folded sheet)."""
    p = np.asarray(points, float); out = [p[0]]; rr = np.broadcast_to(r, len(p))
    for i in range(1, len(p) - 1):
        a, b = p[i - 1] - p[i], p[i + 1] - p[i]; la, lb = np.linalg.norm(a), np.linalg.norm(b); a, b = a / la, b / lb; w = math.acos(np.clip(np.dot(a, b), -1, 1)); q = min(rr[i] / max(math.tan(w / 2), 1e-6), la * .49, lb * .49)
        if w > math.pi - .02 or rr[i] <= 0: out.append(p[i]); continue
        s, e = p[i] + a * q, p[i] + b * q; m = unit(a + b); h = q / math.cos(w / 2); c = p[i] + m * h; R = np.linalg.norm(s - c); n = max(1, round(seg * (math.pi - w) / (math.pi / 2))); u, v = unit(s - c), unit(e - c); g = math.acos(np.clip(np.dot(u, v), -1, 1)); out += [c + R * (u * math.sin(g * (1 - k / n)) + v * math.sin(g * k / n)) / max(math.sin(g), 1e-9) for k in range(n + 1)]
    return np.array(out + [p[-1]])


def soft(points, r, seg=2):
    """Closed outline with round corners."""
    p = np.asarray(points, float); m = (p[:1] + p[-1:]) / 2; return bent(np.vstack([m, p, m]), np.concatenate([[0], np.broadcast_to(r, len(p)), [0]]), seg)[:-1]


def circle(r, n, start=0.0): a = start + np.arange(n) * 2 * math.pi / n; return np.stack([r * np.cos(a), r * np.sin(a)], 1)


def rounded(w, h, r, seg=2, o=(0, 0)):
    """Rectangle w x h with round corners, counterclockwise."""
    r = min(r, w / 2 - 1e-5, h / 2 - 1e-5); out = []
    for cx, cy, a in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for k in range(seg + 1): b = math.radians(a + 90 * k / seg); out.append((o[0] + cx * (w / 2 - r) + r * math.cos(b), o[1] + cy * (h / 2 - r) + r * math.sin(b)))
    return np.array(out)


def area2(p): p = np.asarray(p, float); q = np.roll(p, -1, 0); return float((p[:, 0] * q[:, 1] - p[:, 1] * q[:, 0]).sum() / 2)


def inside(q, poly):
    """Which points q lie in the polygon."""
    p = np.asarray(poly, float); a, b = p, np.roll(p, -1, 0); x, y = q[:, :1], q[:, 1:2]; c = ((a[:, 1] > y) != (b[:, 1] > y)) & (x < (b[:, 0] - a[:, 0]) * (y - a[:, 1]) / np.where(b[:, 1] == a[:, 1], 1e-12, b[:, 1] - a[:, 1]) + a[:, 0]); return c.sum(1) % 2 == 1


def away(q, poly):
    """Distance of the points q to the closed line."""
    p = np.asarray(poly, float); a, d = p[None], (np.roll(p, -1, 0) - p)[None]; t = np.clip(((q[:, None] - a) * d).sum(2) / np.maximum((d * d).sum(2), 1e-18), 0, 1); return np.linalg.norm(q[:, None] - a - d * t[..., None], axis=2).min(1)


def fill(outline, holes=(), step=.05, extra=None):
    """Points and triangles of a flat area with a net of `step`; `extra`: more points (creases)."""
    ring = lambda p: split(np.vstack([p, p[:1]]), step)[:-1] if step else np.asarray(p, float)
    R = [ring(np.asarray(p, float)) for p in [outline, *holes]]; P = np.vstack(R); E, n = [], 0
    for r in R: E += [(n + i, n + (i + 1) % len(r)) for i in range(len(r))]; n += len(r)
    if extra is not None and len(extra): q = np.asarray(extra, float); k = inside(q, R[0]); k[k] = np.min([away(q[k], r) for r in R], axis=0) > step * .25; [k.__iand__(~inside(q, r)) for r in R[1:]]; P = np.vstack([P, q[k]])
    if step:
        lo, hi = R[0].min(0), R[0].max(0); m = np.maximum(np.ceil((hi - lo) / step), 1).astype(int); g = np.stack(np.meshgrid(*[np.linspace(lo[i], hi[i], m[i] + 1)[1:-1] for i in (0, 1)], indexing="ij"), -1).reshape(-1, 2)
        if len(g): k = inside(g, R[0]); [k.__iand__(~inside(g, r)) for r in R[1:]]; k[k] = np.linalg.norm(g[k][:, None] - P[None], axis=2).min(1) > step * .45; k[k] = np.min([away(g[k], r) for r in R], axis=0) > step * .3; P = np.vstack([P, g[k]])
    v, _, f, *_ = delaunay_2d_cdt([Vector(p) for p in P], E, [], 0, 1e-7); v = np.array([tuple(p) for p in v]); f = np.array([tuple(t) for t in f if len(t) == 3]); c = v[f].mean(1); k = inside(c, R[0]); [k.__iand__(~inside(c, r)) for r in R[1:]]; f = f[k]; a = v[f]; s = (a[:, 1, 0] - a[:, 0, 0]) * (a[:, 2, 1] - a[:, 0, 1]) - (a[:, 1, 1] - a[:, 0, 1]) * (a[:, 2, 0] - a[:, 0, 0]); f = f[np.abs(s) > 1e-10]; s = s[np.abs(s) > 1e-10]; f[s < 0] = f[s < 0][:, ::-1]; return v, f


class Kit:
    def __init__(k): k.charts, k.count, k.group, k.s = [], 0, 0, dict(draw="nose", mat="white", den=1.0, crease=52.0, far=True, look={}, M=np.eye(4))

    @contextmanager
    def on(k, at=None, **kw):
        """Everything made inside gets these settings; `at` = its place."""
        old = k.s; k.s = {**old, **kw, "look": {**old["look"], **kw.get("look", {})}}
        if at is not None: k.s["M"] = old["M"] @ at
        try: yield k
        finally: k.s = old

    @contextmanager
    def one(k):
        """What is made inside is one object."""
        k.count += k.group == 0; k.group += 1
        try: yield k
        finally: k.group -= 1

    def add(k, P, st, T0, T1=None, **kw):
        """One chart. toward = direction its outside has to look to: it is turned round if it does not."""
        s = {**k.s, **{a: b for a, b in kw.items() if a != "look"}, "look": {**k.s["look"], **kw.get("look", {})}}
        if not k.group: k.count += 1
        P, st = np.asarray(P, float), np.asarray(st, float); want = kw.get("toward")
        if want is not None:
            a = P[np.asarray(T0, int).reshape(-1, 3)]
            if np.dot(np.cross(a[:, 1] - a[:, 0], a[:, 2] - a[:, 0]).sum(0), want) < 0: T0, st = np.asarray(T0)[:, ::-1], st * (-1, 1); T1 = None if T1 is None else np.asarray(T1)[:, ::-1]
        P = P @ s["M"][:3, :3].T + s["M"][:3, 3]; T0 = np.asarray(T0, int).reshape(-1, 3); T1 = T0 if T1 is None else np.asarray(T1, int).reshape(-1, 3)
        if not s["far"]: T1 = T1[:0]
        if np.linalg.det(s["M"][:3, :3]) < 0: T0, T1 = T0[:, ::-1], T1[:, ::-1]
        _, first, same = np.unique(np.round(np.column_stack([P, st]) / 1e-6).astype(np.int64), axis=0, return_index=True, return_inverse=True); same = same.ravel(); P, st, T0, T1 = P[first], st[first], same[T0], same[T1]; T0, T1 = (t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 2] != t[:, 0])] for t in (T0, T1))          # the middle of a disc is one point, else its picture falls apart
        k.charts.append(dict(id=len(k.charts), P=P, st=st, T0=T0, T1=T1, obj=k.count, marks=[], **{a: s[a] for a in ("draw", "mat", "den", "crease", "look")})); return k.charts[-1]

    # ------------------------------------------------------------ surfaces
    def grid(k, P, st=None, fi=None, fj=None, flip=False, **kw):
        """Net of points (along s, along t): outside is where s x t points. fi, fj: rows and columns of the far version."""
        P = np.asarray(P, float); m, n = P.shape[:2]
        if flip: P = P[::-1]; fi = None if fi is None else [m - 1 - i for i in fi][::-1]
        if st is None: q = [np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=a), axis=2).mean(1 - a))]) for a in (0, 1)]; st = np.stack(np.meshgrid(*q, indexing="ij"), -1)
        elif flip: st = np.asarray(st)[::-1]
        ids = np.arange(m * n).reshape(m, n); F = P.reshape(-1, 3)
        def net(I, J):
            q = ids[np.ix_(I, J)]; a, b, c, d = q[:-1, :-1].ravel(), q[1:, :-1].ravel(), q[1:, 1:].ravel(), q[:-1, 1:].ravel(); w = np.linalg.norm(F[a] - F[c], axis=1) <= np.linalg.norm(F[b] - F[d], axis=1) + 1e-9; T = np.vstack([np.stack([a, b, np.where(w, c, d)], 1), np.stack([np.where(w, a, b), c, d], 1)]); ar = np.linalg.norm(np.cross(F[T[:, 1]] - F[T[:, 0]], F[T[:, 2]] - F[T[:, 0]]), axis=1); return T[ar > 1e-9]
        return k.add(F, np.asarray(st).reshape(-1, 2), net(range(m), range(n)), net(range(m) if fi is None else fi, range(n) if fj is None else fj), **kw)

    def sheet(k, outline, holes=(), step=.05, warp=None, back=None, extra=None, far_step=None, **kw):
        """Flat or bent area, outside = +z of the current place. warp: (n, 2) -> (n, 3) bends it. back: distance of a second side behind it that shares the picture."""
        warp = warp or (lambda q: np.column_stack([q, np.zeros(len(q))])); v, f = fill(outline, holes, step, extra); w, g = fill(outline, [h for h in holes if abs(area2(h)) > .004], far_step or max(step * 3.5, .22)); P, st = np.vstack([warp(v), warp(w)]), np.vstack([v, w])
        c = k.add(P, st, f, g + len(v), **kw)
        if back: k.back(c, back)
        return c

    def pressed(k, outline, at, edge=.012, r=.004, step=.06, holes=(), **kw):
        """Panel of sheet metal with a round edge that is folded back all round. at(q, d) = place of the points q of its flat picture, d behind the face."""
        o = split(np.vstack([outline, outline[:1]]), step)[:-1]; o = o if area2(o) > 0 else o[::-1]; e = unit(np.roll(o, -1, 0) - o); b = unit(np.roll(e, 1, 0)); m = unit(np.stack([-e[:, 1] - b[:, 1], e[:, 0] + b[:, 0]], 1)); n = o + m * r; c = lambda q: np.vstack([q, q[:1]])
        with k.one(): f = k.sheet(n, holes, step=step, warp=lambda q: at(q, 0), **kw); k.grid(np.stack([at(c(n), 0), at(c(o + m * r * .3), r * .3), at(c(o), r), at(c(o), edge)], 1), fj=(0, 2, 3), **{**kw, "toward": None})
        return f

    def back(k, c, d):
        """A second side of the chart c, d metres behind it, with the picture of the front."""
        P = c["P"]; T = c["T0"]; n = np.zeros_like(P); a = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); [np.add.at(n, T[:, i], a) for i in range(3)]; T = c["T1"]; a = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]) if len(T) else np.zeros((0, 3)); [np.add.at(n, T[:, i], a) for i in range(3)]; k.charts.append({**c, "P": P - unit(n) * d, "T0": c["T0"][:, ::-1], "T1": c["T1"][:, ::-1], "marks": [], "twin": c["id"], "id": len(k.charts), "obj": -c["obj"]})

    def sweep(k, path, ring, up=(0, 0, 1), scale=None, closed=True, caps=(0, 0), fi=None, fj=None, fixed=False, flip=False, **kw):
        """A ring (n, 2) carried along a line. Its x axis starts square to the line and to `up`, its y axis along `up`. fixed: the ring is not turned with the line (folded sheets)."""
        p = np.asarray(path, float); d = np.gradient(p, axis=0); d = unit(np.vstack([p[1] - p[0], unit(np.diff(p, axis=0))[:-1] + unit(np.diff(p, axis=0))[1:] if len(p) > 2 else np.zeros((0, 3)), p[-1] - p[-2]])); ring = np.asarray(ring, float); up = np.asarray(up, float)
        if fixed: B = np.repeat(unit(up)[None], len(p), 0); A = np.repeat(unit(np.cross(unit(up), unit(p[-1] - p[0])))[None], len(p), 0)
        else:
            a = unit(np.cross(up, d[0])) if np.linalg.norm(np.cross(up, d[0])) > .05 else unit(np.cross((1, 0, 0) if abs(d[0][0]) < .8 else (0, 1, 0), d[0])); A = [a]
            for i in range(1, len(p)): a = a - d[i] * np.dot(a, d[i]); a = unit(a); A.append(a)
            A = np.array(A); B = np.cross(d, A)
        if closed and area2(ring) > 0: ring = ring[::-1]
        if closed: ring = np.vstack([ring, ring[:1]])
        s = np.ones(len(p)) if scale is None else np.broadcast_to(scale, len(p)); P = p[:, None] + (A[:, None] * ring[None, :, :1] + B[:, None] * ring[None, :, 1:]) * s[:, None, None]
        with k.one():
            c = k.grid(P, fi=fi, fj=fj, flip=flip, **kw)
            for e, on in enumerate(caps):
                if on: q = ring[:-1] if closed else ring; i = -1 if e else 0; v, f = fill(q, step=None); M = np.eye(4); M[:3, 0], M[:3, 1], M[:3, 2], M[:3, 3] = A[i], B[i], np.cross(A[i], B[i]), p[i]; out = np.dot(M[:3, 2], d[i]) * (1 if e else -1) > 0; Q = p[i] + (A[i] * v[:, :1] + B[i] * v[:, 1:]) * s[i]; k.add(Q, v * s[i] * ((1, 1) if out else (-1, 1)), f if out else f[:, ::-1], **kw)
        return c

    def tube(k, points, r, sides=8, step=.055, smooth=True, up=(0, 0, 1), caps=(0, 0), scale=None, bend=20.0, **kw):
        """Hose, pipe or cable. smooth: line runs smoothly through the points; False: the points as they are. r may be a list: one radius for every given point."""
        p = curve(points, step, bend) if smooth else split(np.asarray(points, float), step); rr = r if np.isscalar(r) else None
        if rr is None: q = np.asarray(points, float); w = np.array([np.argmin(np.linalg.norm(p - x, axis=1)) for x in q]); l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]); scale = np.interp(l, l[w], r); rr = 1.0
        size = rr if np.isscalar(r) else float(np.max(r)); keep, last = [0], 0
        for i in range(1, len(p) - 1):
            a, b = p[last], p[i + 1]; m = p[last + 1:i + 1]; h = np.linalg.norm(np.cross(m - a, unit(b - a)), axis=1).max() if len(m) else 0
            if h > .003 + .5 * size or np.linalg.norm(b - a) > .15: keep.append(i); last = i
        n = 4 if size > .012 and sides >= 8 else 3; fj = sorted({round(i * sides / n) for i in range(n + 1)}); kw.setdefault("far", k.s["far"] and size >= .006); kw.setdefault("crease", 100.0); return k.sweep(p, circle(rr, sides, .3), up=up, scale=scale, fi=keep + [len(p) - 1], fj=fj, caps=caps, **kw)

    def lathe(k, profile, sides=16, coarse=8, inside=False, arc=None, **kw):
        """Turned part round the z axis of the place. profile: (radius, z) from the middle of the lower side over the outside to the middle of the upper side; coarse: sides of the far version, 0 = none; inside: the hollow side is seen."""
        p = np.asarray(profile, float); d = np.diff(p, axis=0); l = np.linalg.norm(d, axis=1); p = p[np.concatenate([[True], l > 1e-6])]; d = np.diff(p, axis=0); flat = np.abs(d[:, 0]) > .6 * np.abs(d[:, 1]); a = np.linspace(0, 2 * math.pi, sides + 1) if arc is None else np.radians(np.linspace(*arc, sides + 1)); i, m = 0, len(d); fa = sorted({round(q * sides / coarse) for q in range(coarse + 1)}) if coarse else None; c = None; kw = kw if coarse else {**kw, "far": False}
        with k.one():
            while i < m:
                j = i
                while j < m and flat[j] == flat[i] and (not flat[i] or (d[j, 0] > 0) == (d[i, 0] > 0)): j += 1
                q = p[i:j + 1]; P = np.stack([np.cos(a)[:, None] * q[:, 0], np.sin(a)[:, None] * q[:, 0], np.repeat(q[None, :, 1], len(a), 0)], -1)
                if flat[i]: s = -1 if (d[i, 0] > 0) != inside else 1; st = np.stack([P[..., 0] * s, P[..., 1]], -1)
                else: rm = float(q[:, 0].max()); t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]); st = np.stack(np.meshgrid(a * rm * (-1 if inside else 1), t, indexing="ij"), -1)
                fj = list(range(len(q))) if len(q) < 4 else sorted({0, len(q) // 2, len(q) - 1}); c = k.grid(P, st=st, fi=fa, fj=fj, flip=inside, **kw); i = j
        return c

    def prism(k, poly, z0, z1, c=.003, caps=(1, 1), **kw):
        """Upright body over a polygon with cut edges of width c. caps: lower and upper face."""
        p = np.asarray(poly, float); p = p[::-1] if area2(p) < 0 else p; n = len(p); e = unit(np.roll(p, -1, 0) - p); b = unit(np.roll(e, 1, 0)); c = min(c, (z1 - z0) * .3); lo = p - b * c; hi = p + e * c; ring = np.stack([lo, hi], 1).reshape(-1, 2) if c else p; m = unit(np.stack([-e[:, 1], e[:, 0]], 1) + np.stack([-b[:, 1], b[:, 0]], 1)); co = np.clip((m * np.stack([-e[:, 1], e[:, 0]], 1)).sum(1), .35, 1); inn = p + m * (c / co)[:, None]
        with k.one():
            r = np.vstack([ring, ring[:1]]); P = np.stack([np.column_stack([r, np.full(len(r), z)]) for z in (z0 + c, z1 - c)], 1); f = np.vstack([p, p[:1]]); s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(r, axis=0), axis=1))]); mid = (s[0::2] + np.append(s[1::2], s[-1] + (s[1] if c else 0)))[: n + 1] / 2 if c else s; st = np.stack(np.meshgrid(s, [0, z1 - z0 - 2 * c], indexing="ij"), -1); a = np.arange(len(r) - 1); T0 = np.vstack([np.stack([a * 2, a * 2 + 2, a * 2 + 3], 1), np.stack([a * 2, a * 2 + 3, a * 2 + 1], 1)])
            if c: F = np.stack([np.column_stack([f, np.full(n + 1, z)]) for z in (z0, z1)], 1).reshape(-1, 3); sf = np.stack(np.meshgrid(np.clip(mid, 0, s[-1]), [0, z1 - z0 - 2 * c], indexing="ij"), -1).reshape(-1, 2); a = np.arange(n); o = len(r) * 2; T1 = np.vstack([np.stack([a * 2, a * 2 + 2, a * 2 + 3], 1), np.stack([a * 2, a * 2 + 3, a * 2 + 1], 1)]) + o; side = k.add(np.vstack([P.reshape(-1, 3), F]), np.vstack([st.reshape(-1, 2), sf]), T0, T1, **kw)
            else: side = k.add(P.reshape(-1, 3), st.reshape(-1, 2), T0, **kw)
            top = None
            for up, on in enumerate(caps):
                if not on: continue
                z, zc = (z1, z1 - c) if up else (z0, z0 + c); v, t = fill(inn if c else p, step=None); v = v[:n]
                if c: q = np.vstack([inn, ring, p]); Q = np.column_stack([q, np.concatenate([np.full(n, z), np.full(2 * n, zc), np.full(n, z)])]); i = np.arange(n); j = (i + 1) % n; o = n + 2 * i; t0 = np.vstack([t, np.stack([o + 1, n + 2 * j, j], 1), np.stack([o + 1, j, i], 1), np.stack([o, o + 1, i], 1)]); t1 = t + 3 * n
                else: Q = np.column_stack([p, np.full(n, z)]); t0 = t1 = t
                cap = k.add(Q, Q[:, :2] * ((1, 1) if up else (-1, 1)), t0 if up else t0[:, ::-1], t1 if up else t1[:, ::-1], **kw); top = cap if up else top
        return top or side

    def box(k, lo, hi, c=.003, caps=(1, 1), **kw): return k.prism([(lo[0], lo[1]), (hi[0], lo[1]), (hi[0], hi[1]), (lo[0], hi[1])], lo[2], hi[2], c, caps, **kw)

    # ------------------------------------------------------------ small things
    def bolt(k, p, n, d=.016, h=.009, washer=0.0, **kw):
        """Head of a hexagon bolt, d = width across the corners."""
        kw = {"mat": "bolt", "far": False, "den": 1.25 * k.s["den"], **kw}
        with k.on(at=frame(p, (.37, .61, .2) if abs(unit(n)[0]) < .7 else (.2, .37, .61), n)), k.one():
            if washer: k.lathe([(washer, 0), (washer, .0022), (0, .0022)], 10, 0, **kw)
            k.prism(circle(d / 2, 6), 0, h, 0, (0, 1), **kw)

    def clamp(k, p, n, r, w=.011, screw=(0, 0, 1), **kw):
        """Hose clamp with its screw."""
        kw = {"mat": "clamp", "far": False, **kw}; M = frame(p, screw, n)
        with k.on(at=M): k.lathe([(r, -w / 2), (r + .0022, -w / 2), (r + .0022, w / 2), (r, w / 2)], 12, 0, crease=40, **kw); k.box((r, -.009, -w * .55), (r + .011, .009, w * .55), .0015, **kw)

    def wire(k, points, r=.0028, mat="wire_black", **kw): return k.tube(points, r, sides=4 if r < .0035 else 5, step=.06, bend=28, mat=mat, **{"far": False, **kw})

    def ends(k, p, d, colors, spread=.02, length=.05, seed=0, plug=False, **kw):
        """Loose end of a loom at p, pointing to d: single wires that spread, with bare copper; or a plug."""
        g = np.random.default_rng(seed); d = unit(d); a = unit(np.cross(d, (.3, .5, .8))); b = np.cross(d, a)
        for i, c in enumerate(colors):
            w = i * 2.4 + g.random(); l = length * (.6 + .7 * g.random()); o = (a * math.cos(w) + b * math.sin(w)); q = [np.asarray(p) + o * .003, np.asarray(p) + d * l * .5 + o * spread * .35, np.asarray(p) + d * l + o * spread + np.array([0, 0, -.35 * l * g.random()])]; k.wire(q, .0023, c, **kw)
            if not plug: e = unit(q[2] - q[1]); k.tube([q[2] - e * .001, q[2] + e * .008], .0014, sides=4, smooth=False, mat="copper", far=False, **kw)
        if plug:
            with k.on(at=frame(np.asarray(p) + d * length, a, d)): k.box((-.013, -.009, -.006), (.013, .009, .022), .002, mat="plug", far=False)

    # ------------------------------------------------------------ painted details
    def mark(k, charts, kind, points, **kw):
        """A detail painted on the nearest of the charts. points: (n, 3) in the current place; one mark per call, a line if there are several points."""
        charts = charts if isinstance(charts, (list, tuple)) else [charts]; p = np.atleast_2d(np.asarray(points, float)) @ k.s["M"][:3, :3].T + k.s["M"][:3, 3]; best = min(charts, key=lambda c: nearest(c, p)[1].max()); st, d = nearest(best, p); best["marks"].append(dict(kind=kind, st=st.round(5).tolist(), **kw)); return best


def nearest(c, p):
    """Place in the picture of the chart c that lies nearest to every point p, and the distance."""
    T = c["T0"]; a, b, d = c["P"][T[:, 0]], c["P"][T[:, 1]], c["P"][T[:, 2]]; e, f = b - a, d - a; n = np.cross(e, f); nn = np.maximum((n * n).sum(1), 1e-20); out, dist = [], []
    for q in p:
        w = q - a; v = (np.cross(w, f) * n).sum(1) / nn; u = (np.cross(e, w) * n).sum(1) / nn; v, u = np.clip(v, 0, 1), np.clip(u, 0, 1); s = np.maximum(v + u, 1); v, u = v / s, u / s; g = np.linalg.norm(a + e * v[:, None] + f * u[:, None] - q, axis=1); i = int(np.argmin(g)); S = c["st"][T[i]]; out.append(S[0] + (S[1] - S[0]) * v[i] + (S[2] - S[0]) * u[i]); dist.append(g[i])
    return np.array(out), np.array(dist)
