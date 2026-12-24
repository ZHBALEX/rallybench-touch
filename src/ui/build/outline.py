"""Plane geometry for the typeface: outlines made of straight lines and circular arcs, thick strokes along such lines, and their union.

A segment is ('L', p, q) or ('A', centre, radius, a0, a1): arc from angle a0 to a1 (radians, a1 > a0 = counter-clockwise).
A contour is a closed list of segments, the inside is on its left. A shape is a list of contours. union() joins shapes into contours without overlaps."""
import math

PI = math.pi
sub = lambda a, b: (a[0] - b[0], a[1] - b[1])
add = lambda a, b, k=1.0: (a[0] + b[0] * k, a[1] + b[1] * k)
dot = lambda a, b: a[0] * b[0] + a[1] * b[1]
cross = lambda a, b: a[0] * b[1] - a[1] * b[0]
dist = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1])
polar = lambda c, r, t: (c[0] + r * math.cos(t), c[1] + r * math.sin(t))


def at(s, u):
    """Point of a segment, u = 0 … 1."""
    return add(s[1], sub(s[2], s[1]), u) if s[0] == 'L' else polar(s[1], s[2], s[3] + (s[4] - s[3]) * u)


def heading(s, u):
    """Unit direction at u."""
    if s[0] == 'L': d = sub(s[2], s[1]); n = math.hypot(*d); return (d[0] / n, d[1] / n)
    t = s[3] + (s[4] - s[3]) * u; k = 1 if s[4] > s[3] else -1; return (-math.sin(t) * k, math.cos(t) * k)


def length(s): return dist(s[1], s[2]) if s[0] == 'L' else abs(s[4] - s[3]) * s[2]
def flip(s): return ('L', s[2], s[1]) if s[0] == 'L' else ('A', s[1], s[2], s[4], s[3])
def part(s, u, v): return ('L', at(s, u), at(s, v)) if s[0] == 'L' else ('A', s[1], s[2], s[3] + (s[4] - s[3]) * u, s[3] + (s[4] - s[3]) * v)


def offset(s, d):
    """Parallel segment, d to the left."""
    if s[0] == 'L': h = heading(s, 0); n = (-h[1], h[0]); return ('L', add(s[1], n, d), add(s[2], n, d))
    return ('A', s[1], s[2] - d if s[4] > s[3] else s[2] + d, s[3], s[4])


def cut(s, end, p, h):
    """Move one end of a segment (0 or 1) to the place where its line or circle meets the straight line through p with direction h."""
    if s[0] == 'L':
        d = sub(s[2], s[1]); k = cross(sub(p, s[1]), h) / cross(d, h); q = add(s[1], d, k); return ('L', q, s[2]) if end == 0 else ('L', s[1], q)
    m = sub(p, s[1]); b = dot(m, h); c = dot(m, m) - s[2] ** 2; e = math.sqrt(max(0, b * b - c)); old = at(s, end); q = min((add(p, h, -b - e), add(p, h, -b + e)), key=lambda v: dist(v, old))
    t = math.atan2(q[1] - s[1][1], q[0] - s[1][0]); ref = s[3 + end]; t += 2 * PI * round((ref - t) / (2 * PI)); return ('A', s[1], s[2], t, s[4]) if end == 0 else ('A', s[1], s[2], s[3], t)


def join(a, b, p):
    """Common end of two neighbouring parallels at the corner p of the middle line (mitre)."""
    if dist(at(a, 1), at(b, 0)) < 1e-6: return a, b
    assert a[0] == 'L' and b[0] == 'L', 'only straight lines may meet at an angle'
    return cut(a, 1, b[1], heading(b, 0)), cut(b, 0, a[1], heading(a, 0))


def stroke(path, w, cap0=None, cap1=None, closed=False):
    """Shape of a pen of width w along a path. cap: None = cut square, an angle in degrees = cut along that direction, 'round'."""
    path = list(path)
    if closed:
        left, right = [offset(s, w / 2) for s in path], [offset(s, -w / 2) for s in path]
        for side in (left, right):
            for i in range(len(side)): j = (i + 1) % len(side); side[i], side[j] = join(side[i], side[j], at(path[i], 1))
        back = lambda c: [flip(s) for s in reversed(c)]; return [right, back(left)] if area(right) > 0 else [back(left), right]
    for end, cap in ((0, cap0), (1, cap1)):
        if cap == 'round': i = -end; s = path[i]; u = w / 2 / length(s); path[i] = part(s, u, 1) if end == 0 else part(s, 0, 1 - u)
    left, right = [offset(s, w / 2) for s in path], [offset(s, -w / 2) for s in path]
    for side in (left, right):
        for i in range(len(side) - 1): side[i], side[i + 1] = join(side[i], side[i + 1], at(path[i], 1))
    for end, cap in ((0, cap0), (1, cap1)):
        if isinstance(cap, (int, float)):
            p = at(path[-end], end); h = (math.cos(math.radians(cap)), math.sin(math.radians(cap))); left[-end] = cut(left[-end], end, p, h); right[-end] = cut(right[-end], end, p, h)
    out = list(right); a, b = at(right[-1], 1), at(left[-1], 1)
    if cap1 == 'round': c = at(path[-1], 1); t = math.atan2(a[1] - c[1], a[0] - c[0]); out.append(('A', c, w / 2, t, t + PI))
    else: out.append(('L', a, b))
    out += [flip(s) for s in reversed(left)]; a, b = at(left[0], 0), at(right[0], 0)
    if cap0 == 'round': c = at(path[0], 0); t = math.atan2(a[1] - c[1], a[0] - c[0]); out.append(('A', c, w / 2, t, t + PI))
    else: out.append(('L', a, b))
    return [[s for s in out if length(s) > 1e-6]]


def flat(contour, step=PI / 180):
    """Points of a contour, arcs in small steps."""
    p = []
    for s in contour:
        n = 1 if s[0] == 'L' else max(2, math.ceil(abs(s[4] - s[3]) / step)); p += [at(s, i / n) for i in range(n)]
    return p


def area(contour): p = flat(contour, PI / 36); return sum(cross(p[i - 1], p[i]) for i in range(len(p))) / 2


def poly(*pts):
    """Polygon as a shape."""
    c = [('L', pts[i], pts[(i + 1) % len(pts)]) for i in range(len(pts))]; return [c if area(c) > 0 else [flip(s) for s in reversed(c)]]


def turn(shape, w, h):
    """Half a turn about the middle of a box w x h."""
    return [[('L', (w - s[1][0], h - s[1][1]), (w - s[2][0], h - s[2][1])) if s[0] == 'L' else ('A', (w - s[1][0], h - s[1][1]), s[2], s[3] + PI, s[4] + PI) for s in c] for c in shape]


def mirror(shape, w):
    """Left and right exchanged, inside still on the left."""
    return [[flip(('L', (w - s[1][0], s[1][1]), (w - s[2][0], s[2][1])) if s[0] == 'L' else ('A', (w - s[1][0], s[1][1]), s[2], PI - s[3], PI - s[4])) for s in reversed(c)] for c in shape]


def move(shape, dx, dy=0): return [[('L', add(s[1], (dx, dy)), add(s[2], (dx, dy))) if s[0] == 'L' else ('A', add(s[1], (dx, dy)), *s[2:]) for s in c] for c in shape]


def rect(x0, y0, x1, y1): return poly((x0, y0), (x1, y0), (x1, y1), (x0, y1))
def disc(x, y, r): return [[('A', (x, y), r, 0, PI), ('A', (x, y), r, PI, 2 * PI)]]


# ------------------------------------------------------------------ union
def _params(s, pts):
    """Positions of points that lie on a segment."""
    out = []
    for p in pts:
        if s[0] == 'L': d = sub(s[2], s[1]); u = dot(sub(p, s[1]), d) / dot(d, d)
        else:
            t = math.atan2(p[1] - s[1][1], p[0] - s[1][0]); lo, hi = min(s[3], s[4]), max(s[3], s[4]); t += 2 * PI * math.ceil((lo - 1e-9 - t) / (2 * PI))
            u = (t - s[3]) / (s[4] - s[3]) if t <= hi + 1e-9 else -1
        if -1e-9 <= u <= 1 + 1e-9: out.append(min(1, max(0, u)))
    return out


def _meet(a, b):
    """Common points of the lines or circles of two segments."""
    if a[0] == 'L' and b[0] == 'L':
        d, e = sub(a[2], a[1]), sub(b[2], b[1]); k = cross(d, e)
        if abs(k) < 1e-9 * math.hypot(*d) * math.hypot(*e): return [a[1], a[2], b[1], b[2]] if abs(cross(sub(b[1], a[1]), d)) < 1e-5 * math.hypot(*d) else []
        return [add(a[1], d, cross(sub(b[1], a[1]), e) / k)]
    if a[0] == 'A' and b[0] == 'L': a, b = b, a
    if a[0] == 'L':
        h = heading(a, 0); m = sub(a[1], b[1]); q = dot(m, h); e = q * q - dot(m, m) + b[2] ** 2
        if e < -1e-3: return []
        e = math.sqrt(max(0, e)); return [add(a[1], h, -q - e), add(a[1], h, -q + e)]
    d = dist(a[1], b[1])
    if d < 1e-6: return [at(a, 0), at(a, 1), at(b, 0), at(b, 1)] if abs(a[2] - b[2]) < 1e-6 else []
    if d > a[2] + b[2] + 1e-6 or d < abs(a[2] - b[2]) - 1e-6: return []
    x = (d * d + a[2] ** 2 - b[2] ** 2) / (2 * d); y = math.sqrt(max(0, a[2] ** 2 - x * x)); h = ((b[1][0] - a[1][0]) / d, (b[1][1] - a[1][1]) / d); m = add(a[1], h, x); return [add(m, (-h[1], h[0]), y), add(m, (-h[1], h[0]), -y)]


def _gap(s, p):
    """Distance from a point to a segment."""
    if s[0] == 'L': d = sub(s[2], s[1]); u = min(1, max(0, dot(sub(p, s[1]), d) / dot(d, d))); return dist(p, add(s[1], d, u))
    q = polar(s[1], s[2], math.atan2(p[1] - s[1][1], p[0] - s[1][0])); return dist(p, q) if _params(s, [q]) else min(dist(p, at(s, 0)), dist(p, at(s, 1)))


def _winding(pts, p):
    n = 0
    for i in range(len(pts)):
        a, b = pts[i - 1], pts[i]
        if (a[1] <= p[1]) != (b[1] <= p[1]):
            c = cross(sub(b, a), sub(p, a)); n += 1 if b[1] > a[1] and c > 0 else -1 if b[1] <= a[1] and c < 0 else 0
    return n


def union(shapes):
    """One list of contours around everything that lies in any of the shapes."""
    segs = [(i, s) for i, sh in enumerate(shapes) for c in sh for s in c]; pts = [[flat(c, PI / 360) for c in sh] for sh in shapes]; keep = []
    for k, (i, s) in enumerate(segs):
        us = {0.0, 1.0}
        for m, (j, t) in enumerate(segs):
            if m != k: us.update(_params(s, [p for p in _meet(s, t) if _gap(t, p) < 1e-4]))
        us = sorted(us); L = length(s); cuts = [us[0]] + [u for a, u in zip(us, us[1:]) if (u - a) * L > 1e-3]; cuts[-1] = 1.0 if (1 - cuts[-1]) * L < 1e-3 and len(cuts) > 1 else cuts[-1]
        if cuts[-1] != 1.0: cuts.append(1.0)
        for u, v in zip(cuts, cuts[1:]):
            q = part(s, u, v); p, h = at(q, .5), heading(q, .5); ok = True
            for j, sh in enumerate(shapes):
                if j == i: continue
                on = [t for c in sh for t in c if _gap(t, p) < 1e-4]
                if on:                                                                                  # the same edge in two shapes: keep one, or none when the insides are on both sides
                    same = dot(heading(on[0], _params(on[0], [p])[0] if _params(on[0], [p]) else .5), h) > 0; ok = ok and same and i < j
                elif sum(_winding(c, p) for c in pts[j]) > 0: ok = False
                if not ok: break
            if ok: keep.append(q)
    out = []
    while keep:
        c = [keep.pop(0)]
        while dist(at(c[-1], 1), at(c[0], 0)) > 2e-3:
            e, h = at(c[-1], 1), heading(c[-1], 1); near = [k for k, s in enumerate(keep) if dist(at(s, 0), e) < 5e-3]
            if not near: raise ValueError(f'open contour at {e}')
            c.append(keep.pop(max(near, key=lambda k: math.atan2(cross(h, heading(keep[k], 0)), dot(h, heading(keep[k], 0))))))
        out.append(tidy(c))
    return [c for c in out if abs(area(c)) > 1]


def tidy(c):
    """Put pieces of the same line or circle together again."""
    c = list(c); k = 0
    while k < len(c) and len(c) > 2:
        a, b = c[k - 1], c[k]
        if a[0] == b[0] == 'L' and abs(cross(heading(a, 0), heading(b, 0))) < 1e-6 and dot(heading(a, 0), heading(b, 0)) > 0: c[k - 1] = ('L', a[1], b[2]); c.pop(k); continue
        if a[0] == b[0] == 'A' and dist(a[1], b[1]) < 1e-6 and abs(a[2] - b[2]) < 1e-6 and (a[4] > a[3]) == (b[4] > b[3]) and abs(b[4] - b[3]) + abs(a[4] - a[3]) < 2 * PI - 1e-6: c[k - 1] = ('A', a[1], a[2], a[3], a[4] + b[4] - b[3]); c.pop(k); continue
        k += 1
    return c


class Pen:
    """Middle line of a stroke, drawn like with a turtle: Pen(x, y, direction in degrees).f(length).l(radius, angle).r(radius, angle)"""
    def __init__(self, x, y, d): self.p, self.d, self.path = (x, y), math.radians(d), []
    def f(self, n):
        if n > 1e-6: q = polar(self.p, n, self.d); self.path.append(('L', self.p, q)); self.p = q
        return self
    def l(self, r, a): c = polar(self.p, r, self.d + PI / 2); t = self.d - PI / 2; a = math.radians(a); self.path.append(('A', c, r, t, t + a)); self.p = polar(c, r, t + a); self.d += a; return self
    def r(self, r, a): c = polar(self.p, r, self.d - PI / 2); t = self.d + PI / 2; a = math.radians(a); self.path.append(('A', c, r, t, t - a)); self.p = polar(c, r, t - a); self.d -= a; return self
