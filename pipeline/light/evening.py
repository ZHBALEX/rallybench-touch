"""The last shot of the film: evening after the rain. Torn clouds, the sun just above the trees, mist on the meadow. Numbers and numpy functions, the same as the shader nodes in the film's ext_b_air.py
(functions evening, disc, mist) and ext_b.py (dress_final). Reference for the evening part of ambient.wgsl; the film's noise texture is written out here because the clouds are stored as a picture of it."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import numpy as np
from film_light import sun_dir

SUN = dict(azimuth=-76.5, elevation=6.9, power=3.6, haze=.45, color=(1.0, .67, .37))                       # lamp of the shot, as in ext_b.SHOTS
SKY = dict(cover=.36, scale=.45, seed=7.0, gain=.42, glow=3.0, dark=.65, rim=1.0, hor=(.82, .55, .31), warm=(1.0, .60, .26)); STRENGTH = .75      # arguments of air.evening; strength of the world with the sun out
DISC = dict(strength=30.0, size=.56, glow=4.5, spread=2.6, veil=.4, color=(1.0, .58, .24))                 # arguments of air.disc, only camera rays see it
MIST = dict(density=.013, height=2.6, z0=5.0, patch=38.0, clear=.12)                                       # arguments of air.mist
FOG = dict(gain=.44, color=(.62, .54, .47), sun=(1.0, .62, .30), haze=.45)                                 # what dress_final sets in the fog group, the rest is that of film_light.FOG
GLITTER = .14                                                                                             # share of the sun that the film lets the road mirror (air.glitter)
DIR = sun_dir(SUN["azimuth"], SUN["elevation"])


# ---------------------------------------------------------------- Blender's noise texture
U = np.uint32


def _rot(x, k): return (x << U(k)) | (x >> U(32 - k))


def _final(a, b, c):
    for x, y, k in ((2, 1, 14), (0, 2, 11), (1, 0, 25), (2, 1, 16), (0, 2, 4), (1, 0, 14), (2, 1, 24)):
        v = [a, b, c]; v[x] = (v[x] ^ v[y]) - _rot(v[y], k); a, b, c = v
    return c


def hash2(x, y):
    with np.errstate(over="ignore"): k = U(0xdeadbeef + (2 << 2) + 13); return _final(x + k, y + k, np.broadcast_to(k, np.shape(x)))


def hash3(x, y, z):
    with np.errstate(over="ignore"): k = U(0xdeadbeef + (3 << 2) + 13); return _final(x + k, y + k, z + k)


def _grad(h, x, y, z):
    h = h & U(15); u = np.where(h < 8, x, y); v = np.where(h < 4, y, np.where((h == 12) | (h == 14), x, z)); return np.where(h & U(1), -u, u) + np.where(h & U(2), -v, v)


def perlin(p):
    """Signed noise at p (..., 3), about -1 .. 1."""
    i = np.floor(p); f = p - i; X, Y, Z = (i[..., k].astype(np.int64).astype(U) for k in range(3)); x, y, z = f[..., 0], f[..., 1], f[..., 2]; w = f * f * f * (f * (f * 6 - 15) + 10); r = 0.0
    with np.errstate(over="ignore"):
        for c in range(8): a, b, d = c & 1, c >> 1 & 1, c >> 2 & 1; r = r + _grad(hash3(X + U(a), Y + U(b), Z + U(d)), x - a, y - b, z - d) * np.where(a, w[..., 0], 1 - w[..., 0]) * np.where(b, w[..., 1], 1 - w[..., 1]) * np.where(d, w[..., 2], 1 - w[..., 2])
    return .982 * r


def noise(v, scale, detail=4.0, rough=.5, dist=0.0):
    """Output "Factor" of the node Noise Texture, 3D, fBM, normalised."""
    p = np.asarray(v, np.float64) * scale
    if dist:
        bits = lambda x: np.array([x], np.float32).view(U); at = lambda s: np.array([100 + float(hash2(bits(s), bits(k))[0]) / 0xFFFFFFFF * 100 for k in (0.0, 1.0, 2.0)]); p = p + np.stack([perlin(p + at(float(s))) for s in range(3)], -1) * dist
    f, amp, top, s = 1.0, 1.0, 0.0, 0.0
    for _ in range(int(detail) + 1): s = s + perlin(p * f) * amp; top += amp; amp *= rough; f *= 2.0
    r = detail - int(detail); a = .5 * s / top + .5
    return a if not r else a * (1 - r) + (.5 * (s + perlin(p * f) * amp) / (top + amp) + .5) * r


def smooth(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def mix(a, b, t): t = np.asarray(t)[..., None]; return np.asarray(a) * (1 - t) + np.asarray(b) * t


# ---------------------------------------------------------------- sky
def clouds(d):
    """How dense the clouds are in the direction d (..., 3): 0 = gap, 1 = cloud. The only part of the sky that is stored as a picture."""
    h = np.arctan2(DIR[0], DIR[1]); z = np.maximum(d[..., 2], .012); u = d[..., 0] * np.cos(h) - d[..., 1] * np.sin(h); v = d[..., 0] * np.sin(h) + d[..., 1] * np.cos(h); w = z + .055
    f = noise(np.stack([u / w, v / w * .62, np.full(np.shape(u), SKY["seed"])], -1), SKY["scale"], 7.0, .56, .35); return smooth(f, SKY["cover"] - .09, SKY["cover"] + .15)


def sky(d, den=None):
    """Radiance of the evening sky without the disc of the sun."""
    den = clouds(d) if den is None else den; S = SKY; warm = np.array(S["warm"]); z = np.maximum(d[..., 2], .012); c = np.maximum(d @ DIR, 0); hz = np.exp(-10 * z); near, wide, side = c ** 110, c ** 16, c ** 5; k = lambda x, a: a[..., None] * x
    light = k(warm ** .55, c ** 500 * 2.6 * S["glow"]) + k(warm, near * 1.3 * S["glow"]) + k(warm ** 1.1, wide * .30 * S["glow"]); clear = mix((.33, .43, .58), mix((.44, .49, .56), S["hor"], side), hz) + light
    cloud = mix((.25, .30, .39), mix((.34, .38, .44), (.46, .43, .42), side), hz) * S["dark"] + light * ((1 - den) * .70 + .18)[..., None] + k(warm, den * (1 - den) * 4 * (near * 1.6 + wide * .8 + .05)) * S["rim"]
    return mix(clear, cloud, den * (smooth(d[..., 2], .012, .09) * .82 + .15)) * (S["gain"] * STRENGTH)


def veil(d):
    """Streaks of cloud in front of the disc, factor."""
    return 1 - DISC["veil"] * (1 - smooth(noise(np.stack([d[..., 0], d[..., 1], d[..., 2] * 7], -1), 34.0, 3.0, .55, .4), .38, .62))


def disc(d):
    """The sun with its aureole, added to the sky for the camera alone."""
    D = DISC; a = np.degrees(np.arccos(np.minimum(d @ DIR, 1.0))); r = D["size"] / 2; return ((D["strength"] * (1 - smooth(a, r * .8, r * 1.14)) * veil(d) + D["glow"] * np.exp(-a / D["spread"]) + D["glow"] * 1.6 * np.exp(-a / (D["spread"] * .28))) * STRENGTH)[..., None] * np.array(D["color"])


# ---------------------------------------------------------------- mist
def banks(xy):
    """Density of the ground mist at a place of the world, .12 .. 1."""
    M = MIST; return M["clear"] + (1 - M["clear"]) * smooth(noise(np.concatenate([xy, np.zeros(xy.shape[:-1] + (1,))], -1), 1 / M["patch"], 2.5, .5), .36, .66)


def mist(cam, P):
    """Optical depth of the mist between the viewer and P (..., 3), added to that of the fog."""
    M = MIST; v = np.asarray(cam) - P; ln = np.linalg.norm(v, axis=-1); I = v / np.maximum(ln, 1e-9)[..., None]; ln = np.minimum(ln, 900.0); zp = P[..., 2]; zo = zp + I[..., 2] * ln; e = lambda z: np.exp(np.minimum((M["z0"] - z) / M["height"], .9)); dz = zo - zp; flat = np.abs(dz) < .05
    mean = np.where(flat, e(zp), np.maximum((e(zp) - e(zo)) * M["height"] / np.where(flat, 1, dz), 0)); reach = np.minimum(ln, 2.4 * M["height"] / np.maximum(np.abs(I[..., 2]), 1e-3)); q = lambda k: banks((P + I * (reach * k)[..., None])[..., :2]); return mean * M["density"] * ln * (q(.06) + q(.30) + q(.56) + q(.84)) / 4
