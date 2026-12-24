"""Set `under`, step 1: the meshes of the film's car as plain arrays (they give heights, cast shade and serve for the check of distances). Run in Blender with the film's car open:

    BUILD_DIR=... blender -b FILM_DIR/assets/car.blend --python pipeline/car/under_skin.py

All steps: under_skin.py (Blender), under_build.py (Blender: shapes and atlas), under_bake.py (Blender, Cycles: light), under_pack.py (Python with numpy, scipy, Pillow: pictures and pack), pipeline/lib/squeeze.mjs. Everything lies in BUILD_DIR/under."""
import os, re
import bpy
import numpy as np

OUT = os.path.join(os.environ["BUILD_DIR"], "under"); os.makedirs(OUT, exist_ok=True)
SMALL = re.compile(r"^(TYRE|LUG|RIM_|DISC|CALI|NUTS|VALVE|WEIGHT|HUB|UPRIGHT|CALTEXT|AERIAL|DECAL|txt|BADGE)")
V, T, O, names, n0 = [], [], [], [], 0
for o in bpy.data.objects:
    if o.type != "MESH" or SMALL.match(o.name): continue
    me = o.data; me.calc_loop_triangles(); n, m = len(me.vertices), len(me.loop_triangles)
    if not m: continue
    co = np.empty(n * 3, "f4"); me.vertices.foreach_get("co", co); M = np.array(o.matrix_world); t = np.empty(m * 3, "i4"); me.loop_triangles.foreach_get("vertices", t); t = t.reshape(-1, 3); t = t[:, ::-1] if np.linalg.det(M[:3, :3]) < 0 else t; V.append((co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]).astype("f4")); T.append(t + n0); O.append(np.full(m, len(names), "i4")); names.append(o.name); n0 += n
np.savez(os.path.join(OUT, "skin.npz"), V=np.concatenate(V), T=np.concatenate(T), O=np.concatenate(O), names=np.array(names)); print("objects", len(names), "triangles", sum(map(len, T)))
