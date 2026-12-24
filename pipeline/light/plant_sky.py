"""Traced sky visibility inside every plant of the film (Blender, graphics card): each plant stands alone on open ground under the closed sky, light on its real leaves and bark divided by the light on the same plate without the plant.
   ... --python pipeline/light/plant_sky.py -- [spp=512]     -> BUILD_DIR/light/plant_sky.npz: per variant "<name>|p" places (n, 3) in the space of the plant, "|n" normals, "|both" = visibility of a two-sided leaf (light on both sides), "|front" = only the side of the normal (bark, stones), "|leaf" 1 = leaf"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import stage_scene as T, numpy as np, bpy
from stage_scene import E, log
rk = T.rk

if __name__ == "__main__":
    o = T.options(); S = rk.reset(); S["shot"] = "hero"; E.sky(); import veg_lib; L = veg_lib.load(); r = np.random.default_rng(7); col = rk.collection("PLANTS"); gap = 90.0; items = []
    for c, sets in L.items():
        tree = c in ("spruce_edge", "spruce_deep", "birch", "pine")
        for ob in sets[1 if tree else 0]: items.append((ob.name.split(".")[0].rsplit("_", 1)[0], ob, 40000 if tree else 16000))
    side = int(np.ceil(np.sqrt(len(items)))); half = gap * (side + 2) / 2; me = bpy.data.meshes.new("GROUND"); me.from_pydata([(-half * 3, -half * 3, 0), (half * 3, -half * 3, 0), (half * 3, half * 3, 0), (-half * 3, half * 3, 0)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new("GROUND", me); col.objects.link(g)
    m = bpy.data.materials.new("SOIL"); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (.075, .065, .035, 1); b.inputs["Roughness"].default_value = 1; me.materials.append(m); P, N, idx, leaf, off, plants = [], [], [], [], [], []
    for k, (name, ob, n) in enumerate(items):
        at = np.array([(k % side + .5) * gap - gap * side / 2, (k // side + .5) * gap - gap * side / 2, 0.0]); q = bpy.data.objects.new("P_" + name, ob.data); q.location = at; col.objects.link(q); plants.append(q); d = ob.data; d.calc_loop_triangles(); nt = len(d.loop_triangles); t = np.empty(nt * 3, np.int32); d.loop_triangles.foreach_get("vertices", t); a = np.empty(nt, np.float32); d.loop_triangles.foreach_get("area", a); mi = np.empty(nt, np.int32); d.loop_triangles.foreach_get("material_index", mi)
        co = np.empty(len(d.vertices) * 3, np.float32); d.vertices.foreach_get("co", co); co = co.reshape(-1, 3); t = t.reshape(-1, 3); names = [x.name.lower() if x else "" for x in d.materials]; isleaf = np.array([not any(w in x for w in ("bark", "wood", "rock", "stone", "trunk", "log", "stick")) for x in names] or [True])
        w = np.sqrt(np.maximum(a, 0)) * 0 + a; i = r.choice(nt, n, p=w / w.sum()); u = r.random((n, 2)); f = u.sum(1) > 1; u[f] = 1 - u[f]; A, B_, C_ = (co[t[i, j]].astype(np.float64) for j in range(3)); p = A + (B_ - A) * u[:, :1] + (C_ - A) * u[:, 1:]; nn = np.cross(B_ - A, C_ - A); nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-20
        P.append(p); N.append(nn); idx.append(np.full(n, k)); leaf.append(isleaf[np.minimum(mi[i], len(isleaf) - 1)]); off.append(np.tile(at, (n, 1))); print(name, ob.name, nt, "leaf share", round(float(leaf[-1].mean()), 2), names)
    P, N, idx, leaf, off = (np.concatenate(x) for x in (P, N, idx, leaf, off)); T.cycles(int(o.get("spp", 512))); W = P + off; e = .003; res = []
    for hidden in (False, True):
        for q in plants: q.hide_render = hidden
        ob, w, h = T.probes(np.concatenate([W + N * e, W - N * e]), np.concatenate([N, -N]), .003); res.append(T.bake(ob, w, h).reshape(-1, 3)[:2 * len(W), 1].reshape(2, -1).astype(np.float64)); T.remove(ob)
    A, F = res; up = P[:, 2] > .004; both, front = A.sum(0) / np.maximum(F.sum(0), 1e-4), A[0] / np.maximum(F[0], .02); out = {}
    for k, (name, ob, n) in enumerate(items):
        j = (idx == k) & up; out.update({name + "|p": P[j].astype(np.float32), name + "|n": N[j].astype(np.float32), name + "|both": np.clip(both[j], 0, 1.5).astype(np.float32), name + "|front": np.clip(front[j], 0, 1.5).astype(np.float32), name + "|leaf": leaf[j]}); l = j & leaf; print("%-18s leaves %.3f  bark or stone (outside) %.3f" % (name, both[l].mean() if l.any() else -1, front[j & ~leaf].mean() if (j & ~leaf).any() else -1), flush=True)
    np.savez(f"{T.OUT}/plant_sky.npz", **out); log("saved")
