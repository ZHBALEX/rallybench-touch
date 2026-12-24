"""The film project as a source of data. Import this first in every script of this folder: it finds the film, makes its modules importable and knows where results go.

    FILM_DIR    folder of the film project (assets/, sim/)
    BUILD_DIR   folder for intermediate files (default: build)

The modules of the film import bpy at the top, although most of what the stage data needs (route, masks, places of things) is plain numpy.
Outside Blender they get stand-ins for the Blender modules, so the same functions can be called from an ordinary Python."""
import os, shutil, subprocess, sys
import numpy as np
from unittest.mock import MagicMock

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.normpath(os.path.join(HERE, "..", ".."))
FILM = os.environ.get("FILM_DIR", ""); BUILD = os.path.abspath(os.path.join(os.environ.get("BUILD_DIR", "build"), "stage")); OUT = os.path.join(GAME, "public", "assets", "stage")
if not os.path.isdir(os.path.join(FILM, "assets")): raise SystemExit("FILM_DIR must point to the folder of the film project (with assets/ and sim/)")
SIM = os.path.join(FILM, "sim"); os.makedirs(BUILD, exist_ok=True)
sys.path[:0] = [os.path.join(FILM, "assets"), os.path.join(GAME, "pipeline", "lib")]
try: import bpy; BLENDER = True
except ImportError:
    BLENDER = False
    for m in ("bpy", "bmesh", "mathutils", "mathutils.noise", "mathutils.bvhtree", "bpy_extras", "car_rig", "lamps", "spray", "layers", "ext_b_air", "ext_b_mud"): sys.modules[m] = MagicMock(name=m)

import route as R
from pack import write_pack, read_pack, oct_encode, snorm, unorm, interleave

# Five more puddles that the outside shots of the film added to the road (ext_b.py). They belong to every shot, so they belong to the road of the game.
for q in [(830.0, -.15, 4.5, .75, .034), (841.5, -.20, 4.2, .70, .032), (1260.0, .95, 4.5, .62, .034), (1261.0, -.65, 4.0, .55, .028), (1216.0, -.78, 4.2, .58, .029)]:
    if not any(abs(q[0] - p[0]) < 3 and abs(q[1] - p[1]) < .5 for p in R.POOL): R.POOL.append(q)


def sim(name):
    """All arrays of a file in sim/."""
    z = np.load(os.path.join(SIM, name + ".npz")); return {k: z[k] for k in z.files}


def publish(name, meta, arrays, hints=None):
    """Write a pack, squeeze it, put it into the folder of the game in one go (others read these files while we work)."""
    a = os.path.join(BUILD, name); write_pack(a, meta, arrays, hints)
    if shutil.which("node"): place(name)
    else: print(name, "stays in BUILD_DIR: no node here, use publish.py")


def place(name):
    """A finished file from BUILD_DIR into the folder of the game; packs are squeezed on the way."""
    a = os.path.join(BUILD, name); b = os.path.join(OUT, "." + name + ".tmp"); os.makedirs(OUT, exist_ok=True)
    if not name.endswith(".pack"): shutil.copyfile(a, b); os.replace(b, os.path.join(OUT, name)); print("->", name, round(os.path.getsize(os.path.join(OUT, name)) / 1e6, 2), "MB"); return
    subprocess.run(["node", os.path.join(GAME, "pipeline", "lib", "squeeze.mjs"), a, b], check=True, cwd=GAME); os.replace(b, os.path.join(OUT, name)); print("->", os.path.relpath(os.path.join(OUT, name), GAME), round(os.path.getsize(os.path.join(OUT, name)) / 1e6, 2), "MB")


def sd(P, exact=True):
    """Stage coordinates (s, d) of world points (n, 2): nearest point of the centre line, d = signed distance (+ = right). exact=False: like env_build.sd of the film, whose d is the distance to the nearest 25 cm step of the line."""
    from scipy.spatial import cKDTree
    global _tree
    P = np.asarray(P, float); C = np.stack([R.X, R.Y], 1)
    try: _tree
    except NameError: _tree = cKDTree(C)
    dist, i = _tree.query(P, workers=-1); t, r = R.ahead(R.S[i]), R.right(R.S[i]); v = P - C[i]; s, d = R.S[i] + (v * t).sum(1), np.where((v * r).sum(1) >= 0, 1, -1) * dist
    if not exact: return np.clip(s, 0, R.L), d
    k = R._i(s, R.K); s = R.S[i] + (v * t).sum(1) / np.maximum(1 - d * k, .25)
    for _ in range(3): s = np.clip(s, R.S[i] - .5, R.S[i] + .5); v = P - np.stack([R._i(s, R.X), R._i(s, R.Y)], 1); s = s + (v * R.ahead(s)).sum(1) / np.maximum(1 - d * k, .25)
    s = np.clip(np.clip(s, R.S[i] - .5, R.S[i] + .5), 0, R.L); v = P - np.stack([R._i(s, R.X), R._i(s, R.Y)], 1); x = (v * R.right(s)).sum(1); return s, np.where((s > 0) & (s < R.L), x, np.where(x >= 0, 1, -1) * np.hypot(*v.T))
