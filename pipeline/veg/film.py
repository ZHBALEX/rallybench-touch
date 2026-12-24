"""The plants of the film as data: runs the generators of the film scene in plain Python (or inside Blender) and evaluates the colours of their materials.

Nothing is copied from the film: plant tables, colour ramps and gains are read from its own files, so a change there arrives here.
Needs the environment variable FILM_DIR (folder with assets/ and sim/)."""
import ast, inspect, os, sys, types
import numpy as np
sys.dont_write_bytecode = True
FILM = os.environ["FILM_DIR"]; ASSETS = os.path.join(FILM, "assets"); SIM = os.path.join(FILM, "sim")
if ASSETS not in sys.path: sys.path.insert(0, ASSETS)


class _Stub(types.ModuleType):
    """Stands in for Blender's modules: the generators only need numpy, but their files import bpy at the top."""
    def __getattr__(s, k):
        if k.startswith("__"): raise AttributeError(k)
        return type(k, (), {})


try: import bpy                                                                       # noqa: F401
except ImportError:
    for _m in ("bpy", "bmesh", "mathutils"): sys.modules[_m] = _Stub(_m)
import veg, veg_core, veg_floor, veg_mat, veg_trees, side_plan                        # noqa: E402

NAMES = list(veg.SPEC) + list(veg.FLOOR)
CLASSES = {k: list(v) for k, v in side_plan.CLASSES.items()}                          # class of the scatter file -> variants (index = pick % n)
LIFT = side_plan.LIFT["hero"]                                                         # fill light of the cockpit shot, the game uses one value everywhere


def kind(name): return name.rsplit("_", 1)[0]


def _literal(path, name):
    """A constant table from a file of the film that cannot be imported without Blender."""
    for n in ast.parse(open(os.path.join(ASSETS, path), encoding="utf-8").read()).body:
        if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", "") == name: return ast.literal_eval(n.value)
    raise KeyError(name)


def plant(name):
    """The film's Plant object with all its elements (needles, leaves, blades, tubes ...). Records the parts of fern fronds on the way."""
    fn, kw, *tg = veg.SPEC.get(name) or veg.FLOOR[name]; kw = dict(kw)
    if fn in (veg_trees.spruce, veg_trees.pine): kw["target"] = tg[0]
    keep, seen = veg_floor._frond, []
    def record(*a, **k): out = keep(*a, **k); seen.append(out); return out
    veg_floor._frond = record
    try: p = fn(**kw)
    finally: veg_floor._frond = keep
    p.floor = name in veg.FLOOR; p.name = name; p.kind = kind(name); p.fronds = seen; p.seed = kw["seed"]; p.kw = kw; p.target = tg[0] if tg else 1e9; return p


def film_mesh(p, lod="hi", target=None):
    """The mesh that the film uses: list of (vertices, veg attribute, triangles, material)."""
    tg = veg.SPEC.get(p.name, (0, 0))[2:] or (1e9, veg.MID.get(p.kind), p.tr[2]); i = ("hi", "mid", "far").index(lod); g = p.emit(lod, target or tg[i], *(veg.CAL.get(p.name, {}).get(lod, (1, 1)) if i else (1, 1)))
    V, A = np.concatenate(g.v), np.concatenate(g.a); return V, A, [(np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]]) if F.shape[1] == 4 else F, m) for F, m, _ in g.f]


# ---------------------------------------------------------------- the level that the film shows
def shown(p):
    """The cockpit shot of the film never uses the finest plants (shot.py: coarse = 1): close to the road stands the middle level, or the far one where no middle level exists. That is the picture the game has to match."""
    return "mid" if p.name in veg.SPEC or veg.MID.get(p.kind) else "far"


_PIECES = ("tubes", "spikes", "darts", "needle_pairs", "blades", "leaves", "balls")


def pieces(p, lod=None, target=None):
    """The pieces from which the film puts a level together: [(name of the function in veg_core.py, its arguments)] in the order of veg_trees.Plant._emit. target = another number of triangles."""
    rec, keep = [], []; lod = lod or shown(p)
    for m in (veg_trees, veg_floor):
        for n in _PIECES:
            fn = getattr(m, n, None)
            if fn is None: continue
            def wrap(*a, _f=fn, _n=n, _s=inspect.signature(fn), **k): b = _s.bind(*a, **k); b.apply_defaults(); rec.append((_n, dict(b.arguments))); return _f(*a, **k)
            keep.append((m, n, fn)); setattr(m, n, wrap)
    try: film_mesh(p, lod, target)
    finally: [setattr(m, n, fn) for m, n, fn in keep]
    return rec


def tube_orders(p, lod):
    """Which branch orders survive in a level, in the order in which Plant._emit draws them."""
    q = ("hi", "mid", "far").index(lod); share = {0: (1, 1, 1), 1: (1, 1, 1), 2: (1, .55, 0), 3: (1, 0, 0), 9: (1, 1, .5)}; return [t["o"] for t in p.tubes if len(t["P"]) and (t["u"] < share[t["o"]][q]).any()]


# ---------------------------------------------------------------- materials
def _materials():
    """Arguments of every material of the film's library, with the gains that the scene applies to the ramps."""
    keep = {}
    for k in ("foliage", "bark", "mossbed", "twig", "rock", "plain", "wood_end"):
        fn = getattr(veg_mat, k); sig = inspect.signature(fn)
        def rec(*a, _s=sig, _k=k, **kw): b = _s.bind(*a, **kw); b.apply_defaults(); return dict(b.arguments, type=_k)
        keep[k] = fn; setattr(veg_mat, k, rec)
    try: lib = veg_mat.library()
    finally: [setattr(veg_mat, k, f) for k, f in keep.items()]
    gain, stone = _literal("veg_lib.py", "GAIN"), _literal("veg_lib.py", "STONE")
    for m in lib.values():
        g = gain.get(m["name"]); m["gain"] = stone.get(m["name"], 1.0)
        if g and "stops" in m:
            out = []
            for x, c in m["stops"]: c = np.array(c) * g[0] * LIFT ** g[2]; l = c @ [.3, .6, .1]; out.append((x, np.clip(l + (c - l) * g[1], 0, .85)))
            m["stops"] = out
        if "stops" in m: m["rx"] = np.array([x for x, _ in m["stops"]], float); m["rc"] = np.array([c for _, c in m["stops"]], float)
    return lib


MAT = _materials()
TINT = np.array([1.45, 1.38, .80])                                                    # colour of the light that comes through a leaf, one value for all plants in the shader (meta.transTint)


def _through(m):
    """The film gives every kind of leaf its own tint and a brighter back. Translucency and colour factor that send out the same light with the common tint."""
    t, c = m["trans"], np.array(m["tcol"], float); L = np.array([.2126, .7152, .0722]); q = t / (1 - t) * (c @ L) / (TINT @ L); u = q / (1 + q); return u, ((1 - t) + t * c) / ((1 - u) + u * TINT) * (1 + ((m["back"] or 1) - 1) / 2)


for _m in MAT.values():
    if _m["type"] == "foliage": _m["t"], _m["f"] = _through(_m)


def ramp(mat, x):
    m = MAT[mat]; x = np.asarray(x, float); return np.stack([np.interp(x, m["rx"], m["rc"][:, k]) for k in range(3)], -1)


def colour(mat, x, y, r1=.5, r2=.5):
    """Linear base colour of a point with the attribute (x, y); r1, r2 = random numbers of the instance (.5 = mean)."""
    m = MAT[mat]; x, y = np.asarray(x, float), np.asarray(y, float); t = m["type"]
    if t == "foliage": b0, b1 = m["bright"]; i0, i1 = m["ibright"]; return ramp(mat, x + m["inst"] * (r1 - .5)) * (np.maximum(b0 + (b1 - b0) * y, .08) * (i0 + (i1 - i0) * r2))[..., None] * m["f"]
    if t == "twig": return ramp(mat, x) * ((.65 + .65 * np.clip(y, 0, 1)) * (.85 + .30 * r2))[..., None]
    if t == "mossbed": return ramp(mat, x + .12 * (r1 - .5)) * (.60 * (.85 + .30 * r2) * np.ones_like(y))[..., None]                        # mean over the cells of the pattern
    if t == "plain": return np.broadcast_to((np.array(m["col"]) + np.array(m["noise"][0])) / 2 if m["noise"] else np.array(m["col"]), (*x.shape, 3)).copy()
    raise KeyError(mat)


def trans(mat): return MAT[mat]["t"] if MAT[mat]["type"] == "foliage" else 0.0
def rough(mat): r = MAT[mat].get("rough", .75); return float(np.mean(r))
