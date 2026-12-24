"""Python side of in_mesh.cpp (compiled on first use with the C++ compiler of the system) and small helpers for the steps that run outside Blender.
Needs BUILD_DIR (intermediate files); GAME = folder above pipeline/."""
import os, sys, ctypes as C, subprocess, time, json
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.normpath(os.path.join(HERE, "..", "..")); BUILD = os.environ["BUILD_DIR"]; OUT = os.path.join(BUILD, "car_in"); PUB = os.environ.get("CAR_PUB") or os.path.join(GAME, "public", "assets", "car"); sys.path.insert(0, os.path.join(HERE, "..", "lib"))
os.makedirs(OUT, exist_ok=True); T0 = time.time()
SETS = ("cabin", "driver", "wheel")


def log(*a): print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)
def args(): return dict(a.split("=", 1) if "=" in a else (a, "1") for a in sys.argv[1:])


def lib():
    src, so = os.path.join(HERE, "in_mesh.cpp"), os.path.join(OUT, "in_mesh.so")
    if not os.path.exists(so) or os.path.getmtime(so) < os.path.getmtime(src): subprocess.check_call([os.environ.get("CXX", "c++"), "-O3", "-std=c++20", "-march=native", "-ffast-math", "-shared", "-fPIC", "-Wall", "-Wno-unused", "-o", so, src])
    L = C.CDLL(so); L.bvh_new.restype = C.c_void_p; L.pack.restype = C.c_float; return L


L = lib(); L.set_threads(int(os.environ.get("THREADS", "8")))
def p(a): return a.ctypes.data_as(C.c_void_p)
def f4(a): return np.ascontiguousarray(a, "f4")
def u4(a): return np.ascontiguousarray(a, "u4")


class Bvh:
    """Triangles for ray tests."""
    def __init__(s, P, T): s.P, s.T = f4(P), u4(T); s.h = L.bvh_new(p(s.P), p(s.T), C.c_size_t(len(s.T)))
    def __del__(s): L.bvh_free(C.c_void_p(s.h))
def handles(bs): return (C.c_void_p * len(bs))(*[b.h for b in bs])


def closest(bs, o, d, tmin=0.0, tmax=1e9):
    """First hit of rays o + t d -> (t, number of the Bvh or -1, triangle)."""
    o, d = f4(o), f4(d); n = len(o); t = np.empty(n, "f4"); w = np.empty(n, "i4"); tr = np.zeros(n, "u4"); uv = np.zeros((n, 2), "f4"); L.bvh_closest(handles(bs), len(bs), C.c_size_t(n), p(o), p(d), C.c_float(tmin), C.c_float(tmax), p(t), p(w), p(tr), p(uv)); return t, w, tr, uv


def visible(bs, P, T, eyes, cam):
    """-> flags, texels per metre, votes [n,2]: how much of the front and of the back is seen (from inside the car counts 50 times more than from outside)"""
    P, T, E = f4(P), u4(T), f4(np.zeros((0, 5)) if not len(eyes) else np.zeros((len(eyes), 5))); K = E.view("i4")
    for i, (q, k, w) in enumerate(eyes): E[i, :3] = q; K[i, 3] = k; E[i, 4] = w
    fl = np.zeros(len(T), "u1"); need = np.zeros(len(T), "f4"); side = np.zeros((len(T), 2), "f4"); cm = f4(cam); L.visible(handles(bs), len(bs), p(P), p(T), C.c_size_t(len(T)), p(E), len(E), p(cm), p(fl), p(need), p(side)); return fl, need, side


def weld(P, tol=2e-6):
    """Numbers of the points when equal positions count as one."""
    q = np.round(np.asarray(P, "f8") / tol).astype("i8"); q -= q.min(0); s = q.max(0) + 1; k = (q[:, 0] * int(s[1]) + q[:, 1]) * int(s[2]) + q[:, 2]; return np.unique(k, return_inverse=True)[1].astype("u4")


def charts(P, T, W, obj, face, want, opts):
    """opts: one row per object in the order of appearance: smooth, cone, dev, compact, iterations, mode (1 = join pieces), gap (texels), strict, longest side (texels) -> (chart of every face, uv in metres [n,3,2], statistics rms/flipped/bad/double)"""
    n = len(face); O = np.zeros(len(opts), np.dtype([("smooth", "f4"), ("cone", "f4"), ("dev", "f4"), ("kc", "f4"), ("iters", "i4"), ("mode", "i4"), ("gap", "f4"), ("strict", "f4"), ("side", "f4")]))
    for i, o in enumerate(opts): O[i] = tuple(o)
    P, T, W, obj, face, want = f4(P), u4(T), u4(W), u4(obj), u4(face), f4(want); ch = np.empty(n, "i4"); uv = np.empty((n, 3, 2), "f4"); st = np.zeros((400000, 4), "f4"); k = L.charts(p(P), p(T), p(W), p(obj), p(face), p(want), C.c_size_t(n), p(O), p(ch), p(uv), p(st), len(st)); return ch, uv, st[:k].copy()


def pack(tri, first, size, cell=2.0, gap=3, maxh=None):
    tri = f4(tri); first = np.ascontiguousarray(first, "u8"); out = np.zeros((len(first) - 1, 3), "f4"); h = L.pack(p(tri), p(first), len(first) - 1, int(size), C.c_float(cell), int(gap), int(maxh or size), p(out)); return h, out


def raster(uv, W, H=None, widen=0.0):
    """uv [n,3,2] in texels -> (triangle + 1 per texel, weights of corner 1 and 2)"""
    H = H or W; uv = f4(uv); i = np.zeros(W * H, "u4"); w = np.zeros((W * H, 2), "f4"); L.raster(p(uv), C.c_size_t(len(uv)), W, H, C.c_float(widen), p(i), p(w)); return i.reshape(H, W), w.reshape(H, W, 2)
