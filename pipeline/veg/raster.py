"""A small z-buffer rasteriser in numpy for soups of tiny triangles: coverage, visible elements and quick pictures without a renderer."""
import numpy as np


def ids(P, Z, w, h, chunk=6_000_000):
    """Nearest triangle of every pixel. P (n,3,2) corners in pixels (x right, y down), Z (n,3) larger = nearer. Returns (h,w) int32, -1 = nothing."""
    lo, hi = P.min(1), P.max(1); x0 = np.maximum(np.ceil(lo[:, 0] - .5), 0).astype(np.int64); x1 = np.minimum(np.floor(hi[:, 0] - .5), w - 1).astype(np.int64); y0 = np.maximum(np.ceil(lo[:, 1] - .5), 0).astype(np.int64); y1 = np.minimum(np.floor(hi[:, 1] - .5), h - 1).astype(np.int64)
    nx, ny = x1 - x0 + 1, y1 - y0 + 1; k = np.nonzero((nx > 0) & (ny > 0))[0]; out = np.full(w * h, -1, np.int32)
    if not len(k): return out.reshape(h, w)
    n = nx[k] * ny[k]; cut = np.searchsorted(np.cumsum(n), np.arange(chunk, n.sum() + chunk, chunk)); pix, dep, who = [], [], []; a = 0
    for b in np.unique(np.minimum(cut + 1, len(k))):
        t = np.repeat(k[a:b], n[a:b]); j = np.arange(len(t)) - np.repeat(np.cumsum(n[a:b]) - n[a:b], n[a:b]); a = b
        if not len(t): continue
        px, py = x0[t] + j % nx[t], y0[t] + j // nx[t]; A, B, C = P[t, 0], P[t, 1], P[t, 2]; x, y = px + .5, py + .5
        d = (B[:, 0] - A[:, 0]) * (C[:, 1] - A[:, 1]) - (B[:, 1] - A[:, 1]) * (C[:, 0] - A[:, 0]); d = np.where(np.abs(d) < 1e-12, 1e-12, d)
        v = ((x - A[:, 0]) * (C[:, 1] - A[:, 1]) - (y - A[:, 1]) * (C[:, 0] - A[:, 0])) / d; u = ((B[:, 0] - A[:, 0]) * (y - A[:, 1]) - (B[:, 1] - A[:, 1]) * (x - A[:, 0])) / d; m = (v >= 0) & (u >= 0) & (u + v <= 1); t = t[m]; u, v = u[m], v[m]
        pix.append((py[m] * w + px[m])); dep.append((Z[t, 0] * (1 - u - v) + Z[t, 1] * v + Z[t, 2] * u).astype(np.float32)); who.append(t.astype(np.int32))
    if not pix: return out.reshape(h, w)
    pix, dep, who = np.concatenate(pix), np.concatenate(dep), np.concatenate(who); o = np.argsort(dep, kind="stable"); out[pix[o]] = who[o]; return out.reshape(h, w)                                  # the last write (nearest) wins


def view(T, az, el, px, box):
    """Orthographic picture of triangles T (n,3,3). az = side the viewer stands on (0 = +X, counter-clockwise), el = his height; px = metres per pixel; box = (half width, z0, z1). Returns pixel corners, depth, size."""
    c, s = np.cos(az), np.sin(az); ce, se = np.cos(el), np.sin(el); f = np.array([c * ce, s * ce, se]); r = np.array([-s, c, 0]); u = np.cross(f, r); hw, z0, z1 = box; zc = (z0 + z1) / 2; hh = (z1 - z0) / 2 * ce + hw * se
    w, h = int(np.ceil(2 * hw / px)), int(np.ceil(2 * hh / px)); X = (T - np.array([0, 0, zc])) @ np.stack([r, u, f], 1); return np.stack([X[..., 0] / px + w / 2, h / 2 - X[..., 1] / px], -1), X[..., 2], (w, h)


def persp(T, eye, target, hfov, w, h):
    """Perspective picture, triangles behind the camera are dropped. Returns pixel corners, depth, index of the remaining triangles."""
    f = np.subtract(target, eye); f = f / np.linalg.norm(f); r = np.cross(f, [0, 0, 1.0]); r /= np.linalg.norm(r); u = np.cross(r, f); X = (T - np.asarray(eye)) @ np.stack([r, u, f], 1); k = np.nonzero((X[..., 2] > .05).all(1))[0]; X = X[k]; F = w / 2 / np.tan(hfov / 2)
    return np.stack([X[..., 0] / X[..., 2] * F + w / 2, h / 2 - X[..., 1] / X[..., 2] * F], -1), 1 / X[..., 2], k


def seen(T, owner, n, px, box, azs=12, els=(-.04, .12), T2=None):
    """Visible area in m² of every element (owner = element of each triangle, n elements), mean over the views. T2 = more triangles that only hide."""
    A = T if T2 is None else np.concatenate([T, T2]); area = np.zeros(n)
    for e in els:
        for a in np.arange(azs) * 2 * np.pi / azs + e: P, Z, (w, h) = view(A, a, e, px, box); i = ids(P, Z, w, h); i = i[(i >= 0) & (i < len(T))]; area += np.bincount(owner[i], minlength=n)
    return area * px * px / (azs * len(els))


def coverage(T, px, box, bands, azs=6, els=(.05,), sub=1):
    """Covered share of the picture in height bands (mean of the views): (len(bands) - 1,) in m² of silhouette per band."""
    out = np.zeros(len(bands) - 1)
    for e in els:
        for a in np.arange(azs) * 2 * np.pi / azs + e * 3:
            P, Z, (w, h) = view(T, a, e, px, box); i = ids(P, Z, w, h) >= 0; z = (box[1] + box[2]) / 2 + (h / 2 - np.arange(h) - .5) * px / np.cos(e); b = np.searchsorted(bands, z) - 1; r = i.sum(1) * px * px; ok = (b >= 0) & (b < len(out)); out += np.bincount(b[ok], r[ok], minlength=len(out))
    return out / (azs * len(els))
