"""The two suns of the stage and the boxes of the baked visibility, shared by the bake, the packing and the tests. Only numpy.

Everything lies in a frame that is turned to the sun: a = metres towards the sun, u = metres to the right of it (looking at the sun), h = metres above the smoothed ground.
Shadows run along a, so cells may be long in this direction and must be fine across it."""
import math
import numpy as np

# azimuth like a heading (0 = +Y, clockwise), degrees; box = the part of the stage where this sun shines, with a margin
SUNS = [dict(name="hero", azimuth=-41.0, elevation=9.0, u=(224.0, 424.0), a=(250.0, 634.0)),               # s = 355 ... 790
        dict(name="final", azimuth=-76.5, elevation=6.9, u=(650.0, 850.0), a=(440.0, 992.0))]             # s = 1055 ... 1604
SIZE = 1.6                                                                                                # angle under which the film's sun is seen, degrees
FINE, WIDE, GROUND = (.2, 1.0), (2.0, 4.0), (.05, .25)                                                    # texel (u, a) of the volume, of the coarse volume over the whole stage, of the map on the ground
LAYERS, STEP = 28, .12                                                                                    # height of layer k = e^(STEP k) - 1 metres: 0, .13, .27, .43 ... 24.5
REACH = 170.0                                                                                             # the coarse volume ends so far beside the road


def height(k): return np.exp(STEP * np.asarray(k, float)) - 1.0
def layer(h): return np.log1p(np.maximum(h, 0.0)) / STEP


class Frame:
    def __init__(f, sun):
        f.sun = sun; t, e = math.radians(sun["azimuth"]), math.radians(sun["elevation"]); f.ahead = np.array([math.sin(t), math.cos(t)]); f.right = np.array([math.cos(t), -math.sin(t)])
        f.dir = np.array([math.sin(t) * math.cos(e), math.cos(t) * math.cos(e), math.sin(e)]); f.slope = math.tan(e)

    def ua(f, xy): xy = np.asarray(xy, float); return np.stack([xy @ f.right, xy @ f.ahead], -1)
    def xy(f, u, a): return np.asarray(u, float)[..., None] * f.right + np.asarray(a, float)[..., None] * f.ahead

    def wide(f, line):
        """Box of the coarse volume: the whole centre line (n, 2) and REACH metres around it, a whole number of texels."""
        q = f.ua(line); lo, hi = q.min(0) - REACH, q.max(0) + REACH; out = []
        for k, t in enumerate(WIDE): n = int(math.ceil((hi[k] - lo[k]) / t / 4) * 4); m = round((lo[k] + hi[k]) / 2); out.append((m - n * t / 2, m + n * t / 2))
        return out
