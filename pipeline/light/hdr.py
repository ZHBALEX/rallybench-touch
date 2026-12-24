"""Radiance .hdr pictures, RGB9E5 numbers and directions on an equirectangular map. numpy only."""
import numpy as np


def read_hdr(path):
    """(h, w, 3) float32, first row = top of the picture. New run-length format only (what every program writes)."""
    d = open(path, "rb").read(); at = d.index(b"\n\n") + 2; end = d.index(b"\n", at); f = d[at:end].split(); assert f[0] == b"-Y" and f[2] == b"+X", f
    h, w = int(f[1]), int(f[3]); a = np.frombuffer(d, np.uint8, offset=end + 1); out = np.empty((h, 4, w), np.uint8); p = 0
    for y in range(h):
        assert a[p] == 2 and a[p + 1] == 2 and (int(a[p + 2]) << 8 | int(a[p + 3])) == w, "old run-length format"; p += 4
        for c in range(4):
            x = 0; row = out[y, c]
            while x < w:
                n = int(a[p])
                if n > 128: row[x:x + n - 128] = a[p + 1]; x += n - 128; p += 2
                else: row[x:x + n] = a[p + 1:p + 1 + n]; x += n; p += 1 + n
    e = out[:, 3].astype(np.int32); s = np.where(e > 0, np.ldexp(1.0, e - 136), 0).astype(np.float32); return out[:, :3].transpose(0, 2, 1).astype(np.float32) * s[..., None]


def rgb9e5(a):
    """(..., 3) float -> u32 in the layout of rgb9e5ufloat: red in the low bits, 5 bits of shared exponent on top."""
    a = np.clip(np.nan_to_num(np.asarray(a, np.float64)), 0, 65408.0); m = a.max(-1); e = np.maximum(-16, np.floor(np.log2(np.maximum(m, 1e-30)))) + 16; q = 2.0 ** (e - 24)
    up = np.floor(m / q + .5) >= 512; e = np.where(up, e + 1, e); q = 2.0 ** (e - 24); v = np.floor(a / q[..., None] + .5).astype(np.uint32); return v[..., 0] | v[..., 1] << 9 | v[..., 2] << 18 | e.astype(np.uint32) << 27


def rgb9e5_decode(u):
    u = np.asarray(u, np.uint32); q = 2.0 ** ((u >> 27).astype(np.float64) - 24); return (np.stack([u & 511, u >> 9 & 511, u >> 18 & 511], -1) * q[..., None]).astype(np.float32)


def directions(h, w):
    """Unit vectors (h, w, 3) through the texel centres of an equirectangular map as Blender lays it out: row 0 = up, u = .5 - atan2(y, x) / (2 pi). Second value: solid angle of the texels (h, 1)."""
    el = np.pi / 2 - (np.arange(h) + .5) / h * np.pi; az = (.5 - (np.arange(w) + .5) / w) * 2 * np.pi; ce = np.cos(el)[:, None]; d = np.stack([ce * np.cos(az), ce * np.sin(az), np.broadcast_to(np.sin(el)[:, None], (h, w))], -1)
    lo, hi = np.pi / 2 - np.arange(1, h + 1) / h * np.pi, np.pi / 2 - np.arange(h) / h * np.pi; return d, ((np.sin(hi) - np.sin(lo)) * 2 * np.pi / w)[:, None]


# ---------------------------------------------------------------- spherical harmonics, order 2, real, normalised; the usual order of the nine functions
def sh9(n):
    x, y, z = np.moveaxis(np.asarray(n, np.float64), -1, 0); one = np.ones_like(x)
    return np.stack([.282095 * one, .488603 * y, .488603 * z, .488603 * x, 1.092548 * x * y, 1.092548 * y * z, .315392 * (3 * z * z - 1), 1.092548 * x * z, .546274 * (x * x - y * y)], -1)


SH_COS = np.array([1, 2 / 3, 2 / 3, 2 / 3, .25, .25, .25, .25, .25])                     # cosine lobe / pi: radiance coefficients -> irradiance / pi


def sh_irradiance(rad, d, dw):
    """Order-2 coefficients (9, 3) with irradiance / pi (n) = sum c_i * sh9(n)_i for a radiance map (h, w, 3)."""
    return np.einsum("hwi,hwc,hw->ic", sh9(d), rad.astype(np.float64), np.broadcast_to(dw, rad.shape[:2])) * SH_COS[:, None]


def irradiance(rad, d, dw, n):
    """Exact irradiance / pi on a plate with the normal n."""
    c = np.maximum(d @ np.asarray(n, np.float64), 0) * dw; return np.einsum("hw,hwc->c", c, rad) / np.pi
