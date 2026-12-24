"""Scratches in paint, a picture that repeats: public/assets/car/scratch.avif.
R  light damage: loose bundles of short sharp strokes, splinters of paint that are gone; most of the paint stays
G  heavy damage: the same and patches where hundreds of fine grooves have rubbed the paint away, feathered at both ends
B  how deep: 0 = the coat below the paint, 1 = bare metal
A  hairlines in the clear coat
The slide goes along x. One repeat = 1.2 m.      venv/bin/python pipeline/car/scratches.py [preview.png]"""
import sys, os
import numpy as np
from PIL import Image, ImageDraw

SIZE, OVER, METRES = 2048, 2, 1.2
N = SIZE * OVER; M = METRES * 1000; MM = N / M                  # pixels per millimetre
rng = np.random.default_rng(84)


class Layer:
    def __init__(self): self.a = np.zeros((N, N), np.float32); self.sum = None
    def stamp(self, x0, y0, patch, add=False):
        h, w = patch.shape; ix = np.ix_(np.arange(y0, y0 + h) % N, np.arange(x0, x0 + w) % N); self.a[ix] = self.a[ix] + patch if add else np.maximum(self.a[ix], patch)
    def down(self): return self.a.reshape(SIZE, OVER, SIZE, OVER).mean((1, 3))


def stroke(layers, x, y, angle, length, width, strength=1.0, bend=0.0, grit=.5, deep=None, count=None):
    """One groove: pointed ends, uneven width, thin where the surface was low. Millimetres."""
    L, W = length * MM, width * MM; c, s = np.cos(angle), np.sin(angle); pad = W + 3; hx = abs(c) * L / 2 + abs(s) * (abs(bend) * MM + pad) + pad; hy = abs(s) * L / 2 + abs(c) * (abs(bend) * MM + pad) + pad
    x0, y0 = int(np.floor(x * MM - hx)), int(np.floor(y * MM - hy)); w, h = int(2 * hx) + 2, int(2 * hy) + 2
    X, Y = np.meshgrid(np.arange(w) + x0 + .5 - x * MM, np.arange(h) + y0 + .5 - y * MM); u = (X * c + Y * s) / (L / 2); v = -X * s + Y * c - bend * MM * (1 - u * u); inside = np.abs(u) < 1
    def along(step):
        n = max(4, int(length / step)); k = rng.random(n + 2); at = np.clip((u + 1) / 2, 0, 1) * n; i = np.minimum(at.astype(int), n - 1); f = at - i; f = f * f * (3 - 2 * f); return k[i] * (1 - f) + k[i + 1] * f
    slow, fast = along(9), along(1.7); head = np.clip((1 - u) * 5, 0, 1) ** .7 * np.clip((1 + u) * 1.15, 0, 1) ** .8     # starts hard, runs out thin
    half = W / 2 * head * (.42 + .80 * slow) * (1 - grit * .5 * fast); a = (np.clip(half - np.abs(v) + .5, 0, 1) * inside * strength).astype(np.float32)
    for l in layers: l.stamp(x0, y0, a)
    if count is not None: count.stamp(x0, y0, a, True)
    if deep is not None and width > .8: deep.stamp(x0, y0, (np.clip(half * .45 - np.abs(v + W * .12) + .5, 0, 1) * (np.abs(u) < .9) * strength).astype(np.float32))


def splinters(layers, deep, x, y, angle, long, wide, count):
    """Paint that has sprung off: sharp shards that lie side by side along the slide."""
    r = max(long, wide) * .9 + 3; k = 3; n = int(2 * r * MM) + 2; im, core = Image.new('L', (n * k, n * k)), Image.new('L', (n * k, n * k)); d, e = ImageDraw.Draw(im), ImageDraw.Draw(core); c, s = np.cos(angle), np.sin(angle); P = lambda u, v: ((u * c - v * s + r) * MM * k, (u * s + v * c + r) * MM * k)
    for _ in range(count):
        u0, v0 = rng.normal(0, long * .20), rng.normal(0, wide * .27); l = long * rng.uniform(.16, .62); w = min(wide * rng.uniform(.10, .42), l * .5); skew = rng.uniform(-.35, .35) * w; m = int(rng.integers(2, 5)); up = np.sort(rng.uniform(-.8, .75, m)); lo = np.sort(rng.uniform(-.8, .75, m))
        ring = [(-l / 2, skew)] + [(q * l / 2, w * rng.uniform(.22, .55) * (1 - .55 * abs(q))) for q in up] + [(l / 2, -skew)] + [(q * l / 2, -w * rng.uniform(.22, .55) * (1 - .55 * abs(q))) for q in lo[::-1]]
        d.polygon([P(u0 + a, v0 + b) for a, b in ring], 255)
        if w > 1.6: e.polygon([P(u0 + a * .55 + l * .04, v0 + b * .45) for a, b in ring], 255)
    shrink = lambda q: np.asarray(q.resize((n, n), Image.BOX), np.float32) / 255; x0, y0 = int((x - r) * MM), int((y - r) * MM); a = shrink(im)
    for l in layers: l.stamp(x0, y0, a)
    if deep is not None: deep.stamp(x0, y0, shrink(core))


def bundle(layers, deep, x, y, angle, size, count, chips):
    """What one rough spot of an obstacle leaves behind."""
    c, s = np.cos(angle), np.sin(angle); put = lambda a, b: (x + a * c - b * s, y + a * s + b * c)
    for _ in range(count):
        a, b = rng.normal(0, size * .22), rng.normal(0, size * .075); L = np.clip(rng.lognormal(np.log(size * .24), .55), 8, size * .9); w = np.clip(rng.lognormal(np.log(1.05), .55), .45, 4.0); stroke(layers, *put(a, b), angle + rng.normal(0, .05), L, w, 1.0, rng.normal(0, L * .010), rng.uniform(.2, .9), deep)
    for _ in range(chips): a, b = rng.normal(0, size * .16), rng.normal(0, size * .055); w = rng.uniform(6, 20); splinters(layers, deep, *put(a, b), angle + rng.normal(0, .09), w * rng.uniform(1.8, 3.6), w, int(rng.integers(7, 20)))
    for _ in range(count): a, b = rng.normal(0, size * .36), rng.normal(0, size * .15); w = np.clip(rng.lognormal(np.log(1.7), .5), .8, 4.5); splinters(layers, None, *put(a, b), angle + rng.normal(0, .3), w * rng.uniform(1, 2.8), w, 1)       # single flakes around it


def patch(heavy, count, x, y, long, wide, grooves):
    """Rubbed through: many fine grooves, dense in the middle."""
    tilt = rng.normal(0, .03); c, s = np.cos(tilt), np.sin(tilt); rows = [(rng.normal(0, wide * .34), rng.normal(0, long * .10), rng.uniform(.4, 1.3)) for _ in range(9)]
    for _ in range(grooves):
        r = rows[int(rng.integers(9))]; b = r[0] + rng.normal(0, wide * .085); a = r[1] + rng.normal(0, long * .19 * r[2]); L = np.clip(rng.lognormal(np.log(long * .15), .6), 8, long * .7); w = np.clip(rng.lognormal(np.log(.85), .5), .4, 3.2); stroke([heavy], x + a * c - b * s, y + a * s + b * c, tilt + rng.normal(0, .016), L, w, 1.0, rng.normal(0, .6), rng.uniform(.2, .9), None, count)


def spots(count, gap):
    """Places that keep their distance, over the edge of the picture as well."""
    out = []
    for _ in range(40000):
        p = rng.random(2) * M
        if all(np.hypot(*(np.abs(p - q) - M * (np.abs(p - q) > M / 2))) > gap for q in out): out.append(p)
        if len(out) == count: break
    return out


light, heavy, deep, hair, many = Layer(), Layer(), Layer(), Layer(), Layer(); both = [light, heavy]
way = lambda: rng.normal(0, .08) if rng.random() < .66 else rng.choice([-1, 1]) * rng.uniform(.25, .9)
for x, y in spots(34, 140): bundle(both, deep, x, y, way(), rng.uniform(70, 190), int(rng.integers(10, 26)), int(rng.integers(1, 4)))
for x, y in spots(20, 170): stroke(both, x, y, rng.normal(0, .06), rng.uniform(110, 380), rng.uniform(.7, 1.8), 1, rng.normal(0, 5), rng.uniform(.3, .8), deep)       # single long ones
for x, y in spots(26, 150): bundle([heavy], deep, x, y, rng.normal(0, .05), rng.uniform(110, 260), int(rng.integers(14, 34)), int(rng.integers(1, 5)))
for x, y in spots(17, 215): patch(heavy, many, x, y, rng.uniform(150, 400), rng.uniform(18, 62), int(rng.integers(220, 560)))
for _ in range(1700): stroke([hair], rng.random() * M, rng.random() * M, rng.normal(0, .07), np.clip(rng.lognormal(np.log(70), .7), 12, 420), rng.uniform(.3, .6), rng.uniform(.35, .9), rng.normal(0, 2.5), rng.uniform(0, .6))
R, G, B, A = light.down(), heavy.down(), deep.down(), hair.down(); B = np.minimum(np.maximum(B, np.clip((many.down() - 2.1) / 1.6, 0, 1)), np.maximum(R, G))
print('share of the paint gone: light %.1f %%, heavy %.1f %%, metal %.1f %%, hairlines %.1f %%' % tuple(100 * x.mean() for x in (R, G, B, A)))
out = np.clip(np.stack([R, G, B, A], -1) * 255 + .5, 0, 255).astype(np.uint8); path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/car/scratch.avif'); Image.fromarray(out, 'RGBA').save(path, quality=80, subsampling='4:4:4', speed=3); print(os.path.getsize(path) >> 10, 'KB')
if len(sys.argv) > 1:
    lin = lambda c: (np.array(c) / 255.0) ** 2.2; n = SIZE // 2; tiles = []
    def paint(top, below, m): c = lin(top) * (1 - m[..., None]) + lin(below) * m[..., None]; d = (B * np.clip(m * 1.4, 0, 1))[..., None]; return (c * (1 - d) + lin((168, 168, 166)) * d)[:n, :n]
    for top, below in (((176, 22, 26), (222, 220, 214)), ((226, 226, 222), (128, 127, 123))): tiles.append(np.concatenate([paint(top, below, R), paint(top, below, G)], 1))
    Image.fromarray((np.clip(np.concatenate(tiles, 0), 0, 1) ** (1 / 2.2) * 255).astype(np.uint8)).save(sys.argv[1])
