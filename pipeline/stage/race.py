"""Start, finish and stop of the rally stage. The film shows none of them, the game needs them: boards in the paints of the film's road signs, and tape that leads to the finish.

    python pipeline/stage/race.py out.png        a look at the pictures on the boards"""
import sys
import numpy as np

# picture, s, d. Beside the car at rest (s = 10) the driver sees the first pair; the clock stops at s = 1500; the car comes to rest at s = 1576 .. 1587, and the last camera of the replay stands 16 m behind that place and looks back: STOP is at the end of the road, behind that camera at every speed
SIGNS = [("start", 17.0, 3.3), ("start", 17.0, -3.3), ("ahead", 1402.0, 3.3), ("ahead", 1402.0, -3.3), ("finish", 1500.0, 3.3), ("finish", 1500.0, -3.3), ("stop", 1603.4, 3.3)]
TAPES = [(1479.4, 1501.0, 4.9), (1479.4, 1501.0, -4.9)]                                    # from s, to s, d; one stake every 5.2 m as in the film
WIDTH, LOW, TOP = .70, 1.00, 1.76                                                          # board: width, lower edge above the ground; upper end of its tube
RED, YELLOW, BLACK, WHITE, DUST = ((.374, .024, .016), (.555, .338, .018), (.021, .021, .019), (.575, .588, .556), (.13, .105, .075))


def stakes(run):
    """(n, 2) places s, d of the stakes of a tape."""
    a, b, d = run; r = np.random.default_rng([int(a), 1 if d > 0 else 0]); s = np.arange(a, b, 5.2); return np.stack([s + r.uniform(-.25, .25, len(s)), d + r.uniform(-.15, .15, len(s))], 1)


# ---------------------------------------------------------------- pictures: x to the right, y up, centimetres from the lower left corner
def stroke(x, y, path, t):
    """Line of the width t along the points of path, cut off square at both ends."""
    P = np.asarray(path, float); best = np.full(x.shape, 1e9)
    for i, (a, b) in enumerate(zip(P[:-1], P[1:])):
        d = b - a; l = d @ d; u = ((x - a[0]) * d[0] + (y - a[1]) * d[1]) / l; w = np.clip(u, 0, 1); e = np.hypot(x - a[0] - w * d[0], y - a[1] - w * d[1]); e = np.where((i == 0) & (u < 0) | (i == len(P) - 2) & (u > 1), 1e9, e); best = np.minimum(best, e)
    return best < t / 2


def arc(cx, cy, r, a, b, n=24): t = np.radians(np.linspace(a, b, n)); return np.stack([cx + r * np.cos(t), cy + r * np.sin(t)], 1)


def letters(x, y, x0, y0, k=1.0):
    """STOP, letters 20 high and 12 wide."""
    out = np.zeros(x.shape, bool); T = 4.0
    for i, q in enumerate(([np.concatenate([arc(6, 14, 4, 12, 270), arc(6, 6, 4, 90, -168)])], [[(0, 18), (12, 18)], [(6, 19), (6, 0)]], [np.concatenate([arc(6, 14, 4, 0, 180), arc(6, 6, 4, 180, 360), [(10, 14)]])], [[(2, 0), (2, 20)], np.concatenate([[(1, 18)], arc(6.5, 14, 4, 90, -90), [(1, 10)]])])):
        for p in q: out |= stroke((x - x0) / k - 15.2 * i, (y - y0) / k, p, T)
    return out


def plate(x, y, inset, r): q = np.maximum(np.abs(np.stack([x - 35, y - 35])) - (35 - inset - r), 0); return np.hypot(*q) < r


def flag(x, y, chequered):
    """Flag on a stick, a little tilted: masks of the whole, of its light parts and of its dark parts."""
    a = np.radians(-9); u, v = (x - 35.4) / 1.12, (y - 33.6) / 1.12; u, v = u * np.cos(a) + v * np.sin(a), -u * np.sin(a) + v * np.cos(a); stick = (np.abs(u + 17.5) < 1.05) & (v > -23) & (v < 23.5); W, H = 36.5, 24.0; s = (u + 16.6) / W; t = (v + 2.2 - 2.3 * np.sin(s * 2 * np.pi * 1.05) * np.clip(.35 + s, 0, 1)) / H
    cloth = (s > 0) & (s < 1) & (t > 0) & (t < 1); dark = cloth & ((np.floor(s * 5) + np.floor(t * 4)) % 2 == 0) if chequered else np.zeros(x.shape, bool); m = .55
    around = (s > -m / W) & (s < 1 + m / W) & (t > -m / H) & (t < 1 + m / H); return stick, cloth & ~dark, dark, around


def noise(n, size, seed):
    """Soft spots, 0 .. 1."""
    r = np.random.default_rng(seed); out = np.zeros((n, n)); w = 0
    for k, a in ((4, 1), (9, .6), (21, .35), (50, .2)):
        g = r.random((k + 2, k + 2)); p = np.linspace(0, k, n); i = p.astype(int); f = p - i; f = f * f * (3 - 2 * f); A = g[i][:, i] * (1 - f) + g[i][:, i + 1] * f; B = g[i + 1][:, i] * (1 - f) + g[i + 1][:, i + 1] * f; out += a * (A * (1 - f[:, None]) + B * f[:, None]); w += a
    out /= w; return np.clip((out - out.min()) / (out.max() - out.min()), 0, 1)


def art(kind, n, over=4):
    """n x n pixels: colour (linear), occlusion / roughness / metal. First row = upper edge."""
    c = (np.arange(n * over) + .5) / (n * over) * 70; x, y = np.meshgrid(c, 70 - c); ground, line = (YELLOW, BLACK) if kind == "ahead" else (RED, WHITE); im = np.empty((*x.shape, 3)); im[:] = line; im[plate(x, y, 2.1, 3.0)] = ground
    if kind == "stop": im[letters(x, y, 35 - 29.05 * .94, 35 - 9.4, .94)] = WHITE
    else:
        stick, light, dark, around = flag(x, y, kind != "start")
        if kind == "ahead": im[around] = BLACK
        im[stick] = BLACK if kind == "ahead" else WHITE; im[light] = WHITE; im[dark] = BLACK
    im = im.reshape(n, over, n, over, 3).mean((1, 3)); q = dict(start=1, ahead=2, finish=3, stop=4)[kind]; d = noise(n, n, q); low = np.clip(1 - np.linspace(1, 0, n)[:, None] / .16, 0, 1); dirt = np.clip(.02 + .22 * d ** 2 + .22 * low * noise(n, n, q + 9), 0, .5)[..., None]; im = im * (1 - dirt) + np.array(DUST) * dirt
    return im, np.stack([np.ones((n, n)), .36 + .10 * d + .10 * low, np.zeros((n, n))], -1)


if __name__ == "__main__":
    from PIL import Image
    q = np.concatenate([art(k, 480)[0] for k in ("start", "ahead", "finish", "stop")], 1); q = np.clip(q, 0, 1); Image.fromarray((np.where(q <= .0031308, q * 12.92, 1.055 * q ** (1 / 2.4) - .055) * 255 + .5).astype(np.uint8)).save(sys.argv[1])
