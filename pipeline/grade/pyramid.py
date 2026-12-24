"""Bloom, veil and halation as a pyramid: the same arithmetic as src/render/post/light.wgsl in numpy, and the fit of its weights to the kernels of the film.

The film convolves with exact kernels (Fourier transform, 640 pixels wide). The game goes down a pyramid of halved pictures and up again:

    D0 = picture (640 wide), D(k+1) = down(D(k))        down = [1 3 3 1] / 8 along both axes, four bilinear samples
    C  = K * D(n)                                       the smallest level (20 x 12) is convolved with a free kernel, that is the far field
    U(k) = w(k) D(k) + up(U(k+1)), U(n) = C             up = bilinear, repeated it becomes a smooth quadratic spline

The result is a sum of n + 1 bell curves of doubling width, their weights w and the kernel K come from a least-squares fit to the film's kernel on a logarithmic scale of the radius."""
import numpy as np
from scipy.optimize import lsq_linear

SIGMAS = (.7, 1., 1.5, 2.2, 3.3, 4.66, 6.5)          # K = sum of bell curves of these widths, in pixels of the smallest level


def down1(a, ax):
    a = np.moveaxis(a, ax, -1); n = a.shape[-1]; q = np.concatenate([a[..., :1], a, a[..., -1:]], -1); return np.moveaxis((q[..., 0:n - 1:2] + 3 * q[..., 1:n:2] + 3 * q[..., 2:n + 1:2] + q[..., 3:n + 2:2]) / 8, -1, ax)


def up1(a, ax):
    a = np.moveaxis(a, ax, -1); l = np.concatenate([a[..., :1], a[..., :-1]], -1); r = np.concatenate([a[..., 1:], a[..., -1:]], -1); o = np.empty(a.shape[:-1] + (2 * a.shape[-1],), a.dtype); o[..., 0::2] = .75 * a + .25 * l; o[..., 1::2] = .75 * a + .25 * r; return np.moveaxis(o, -1, ax)


def down(a): return down1(down1(a, -1), -2)
def up(a): return up1(up1(a, -1), -2)


def bell(s):
    m = int(np.ceil(4 * s)); g = np.exp(-np.arange(-m, m + 1) ** 2 / (2 * s * s)); return g / g.sum()


def convolve(a, s):
    """Bell curve of width s, edges repeated. a: (c, h, w)"""
    g = bell(s); m = len(g) // 2
    for ax in (-1, -2): b = np.moveaxis(a, ax, -1); b = np.pad(b, [(0, 0)] * (b.ndim - 1) + [(m, m)], "edge"); b = np.apply_along_axis(lambda v: np.convolve(v, g, "valid"), -1, b); a = np.moveaxis(b, -1, ax)
    return a


def responses(a, n, sigmas=SIGMAS):
    """What each term of the sum makes of the picture a: n levels, then the bell curves of the far field."""
    L = [a]
    for _ in range(n): L.append(down(L[-1]))
    out = []
    for k in range(n):
        x = L[k]
        for _ in range(k): x = up(x)
        out.append(x)
    for s in sigmas:
        x = convolve(L[n], s)
        for _ in range(n): x = up(x)
        out.append(x)
    return out


def glow(a, n, w, far, sigmas=SIGMAS):
    """The whole pyramid. a: (c, h, w), sizes divisible by 2^n."""
    L = [a]
    for _ in range(n): L.append(down(L[-1]))
    x = sum((c * convolve(L[n], s) for c, s in zip(far, sigmas) if c), np.zeros_like(L[n]))
    for k in range(n - 1, -1, -1): x = w[k] * L[k] + up(x)
    return x


def cells(kernel, cell):
    """The film's kernel between two cells of cell x cell pixels, as a function of their distance in cells."""
    H, W = kernel.shape; tri = {1: ((0, 1.),), 2: ((-1, .5), (0, 1.), (1, .5))}[cell]; return lambda dy, dx: sum(kernel[(dy * cell + i) % H, (dx * cell + j) % W] * p * q for i, p in tri for j, q in tri)


def fit(kernel, n, cell=1, reach=300, positions=20, far=True, seed=3):
    """kernel: (h, w) table of the film's kernel, distance 0 in [0, 0] (periodic), one entry per pixel of the 640 wide picture. n: number of halvings, cell: 2 = the pyramid starts at half size.
    Light points at several places inside a cell of the smallest level, all pixels around them, error relative to the kernel, every ring of a logarithmic scale counts the same."""
    N = 768 // cell; c = N // 2; rng = np.random.default_rng(seed); H, W = kernel.shape; A, b = [], []; sig = SIGMAS if far else (); yy, xx = np.mgrid[0:N, 0:N]
    for p in rng.integers(0, 2 ** n, (positions, 2)):
        a = np.zeros((1, N, N)); a[0, c + p[0], c + p[1]] = 1; B = [x[0] for x in responses(a, n, sig)]; dy, dx = yy - c - p[0], xx - c - p[1]; r = np.hypot(dy, dx); q = (np.abs(dy) * cell < H // 2 - 4) & (np.abs(dx) * cell < W // 2 - 4) & (r * cell < reach); near = 24 / cell; take = q & ((r < near) | (rng.random(r.shape) < np.minimum(1, (near / np.maximum(r, 1)) ** 2)))
        t = cells(kernel, cell)(dy, dx)
        t = t[take]; r = r[take]; w = 1 / (t + 1e-5 * kernel.max()) / np.maximum(r, .5) * np.where(r < near, 1, r / near); A.append(np.stack([x[take] for x in B], 1) * w[:, None]); b.append(t * w)
    k = 3 * np.sqrt(sum((x * x).sum() for x in b)); A.append(np.full((1, len(B)), k)); b.append(np.full(1, k * kernel.sum())); return lsq_linear(np.concatenate(A), np.concatenate(b), (0 if far else -.02, np.inf)).x           # last line: an even picture must stay as bright as it is


def profile(kernel, w, n, cell=1, far=True, positions=8, seed=9):
    """[(radius from, to, share of the light in this ring: pyramid, film)], radius in pixels of the 640 wide picture."""
    N = 768 // cell; c = N // 2; H, W = kernel.shape; yy, xx = np.mgrid[0:N, 0:N]; E = [0, .5, 1.2, 2.3, 3.3, 5, 8, 12, 18, 27, 40, 60, 90, 130, 190, 260]; s = np.zeros((len(E) - 1, 2)); k = cells(kernel, cell)
    for p in np.random.default_rng(seed).integers(0, 2 ** n, (positions, 2)):
        a = np.zeros((1, N, N)); a[0, c + p[0], c + p[1]] = 1; m = sum(v * x[0] for v, x in zip(w, responses(a, n, SIGMAS if far else ()))); dy, dx = yy - c - p[0], xx - c - p[1]; r = np.hypot(dy, dx) * cell
        for i in range(len(E) - 1): q = (r >= E[i]) & (r < E[i + 1]) & (np.abs(dy) * cell < H // 2); s[i] += (m[q].sum(), k(dy[q], dx[q]).sum()) if q.any() else 0
    return [(E[i], E[i + 1], float(a), float(b)) for i, (a, b) in enumerate(s / positions) if b > 0]
