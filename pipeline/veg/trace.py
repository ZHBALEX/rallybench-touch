"""Traced sky visibility of the plants as the film's cockpit shot shows them (Blender, graphics card). Like pipeline/light/plant_sky.py, which traces the finest level of the small plants; here every plant has the level that is
really in the picture (film.shown). Each stands alone on open ground under the closed sky: light on its leaves and bark divided by the light on the same plate without the plant.

    blender -b --python pipeline/veg/trace.py -- [part=0/3] [spp=384] [names=a,b]     -> BUILD_DIR/veg/trace/<name>.npz: p (n, 3), n (n, 3), front, back = light on the two sides / light in the open, cls = 0 leaf, 1 twig or moss, 2 bark or stone"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path[:0] = [os.path.join(HERE, "../light"), HERE]
import stage_scene as T, numpy as np, bpy
from stage_scene import E, log
import film as F
rk = T.rk; OUT = os.path.join(os.environ["BUILD_DIR"], "veg", "trace"); SOIL = (.075, .065, .035, 1)
TREES = ("spruce_edge", "spruce_deep", "pine", "birch"); CLASS = {m["name"]: 0 if m["type"] == "foliage" else 1 if m["type"] in ("twig", "plain", "mossbed") else 2 for m in F.MAT.values()}


def triangles(me):
    me.calc_loop_triangles(); n = len(me.loop_triangles); t, a, m, c = np.empty(n * 3, np.int32), np.empty(n, np.float32), np.empty(n, np.int32), np.empty(len(me.vertices) * 3, np.float32)
    me.loop_triangles.foreach_get("vertices", t); me.loop_triangles.foreach_get("area", a); me.loop_triangles.foreach_get("material_index", m); me.vertices.foreach_get("co", c); return c.reshape(-1, 3).astype(float), t.reshape(-1, 3), a.astype(float), m


if __name__ == "__main__":
    o = T.options(); S = rk.reset(); S["shot"] = "hero"; E.sky(); import veg_lib, veg_mat, veg, side_plan; os.makedirs(OUT, exist_ok=True); r = np.random.default_rng(7)
    names = [n for n in list(veg.SPEC) + list(veg.FLOOR) if n in o.get("names", n).split(",")]; part = [int(x) for x in o.get("part", "0/1").split("/")]
    if "names" not in o: names = [n for n in names if n in veg.FLOOR and n.rsplit("_", 1)[0] not in ("boulder", "stone")]                              # trees were traced in their middle level already
    names = names[part[0]::part[1]]; lod = {n: "mid" if n in veg.SPEC or veg.MID.get(n.rsplit("_", 1)[0]) else "far" for n in names}
    with bpy.data.libraries.load(os.path.join(os.environ["FILM_DIR"], "assets", "veg.blend"), link=False) as (src, dst): dst.objects = [f"{n}_{lod[n]}" for n in names if f"{n}_{lod[n]}" in src.objects]
    got = {ob.name.split(".")[0].rsplit("_", 1)[0]: ob for ob in dst.objects if ob}; print("missing", [n for n in names if n not in got]); names = [n for n in names if n in got]
    for m in {m for ob in got.values() for m in ob.data.materials}: veg_lib.lighten(m, side_plan.LIFT["hero"])
    veg_mat.freeze_random(); gap = 60.0; side = int(np.ceil(np.sqrt(len(names)))); half = gap * (side + 4); me = bpy.data.meshes.new("GROUND"); me.from_pydata([(-half, -half, 0), (half, -half, 0), (half, half, 0), (-half, half, 0)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new("GROUND", me); S.collection.objects.link(g)
    m = bpy.data.materials.new("SOIL"); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = SOIL; b.inputs["Roughness"].default_value = 1; me.materials.append(m); P, N, idx, cls, at = [], [], [], [], []
    for k, n in enumerate(names):
        ob = got[n]; q = np.array([(k % side + .5) * gap - gap * side / 2, (k // side + .5) * gap - gap * side / 2, 0.0]); S.collection.objects.link(ob); ob.location = q; ob.rotation_euler = (0, 0, 0); ob.scale = (1, 1, 1); c, t, a, mi = triangles(ob.data); kinds = np.array([CLASS[x.name.split(".")[0]] for x in ob.data.materials], np.int8); big = n.rsplit("_", 1)[0] in TREES
        num = 50000 if big else 14000; w = a + a.sum() / len(a) * .3; i = r.choice(len(t), num, p=w / w.sum()); u = r.random((num, 2)); f = u.sum(1) > 1; u[f] = 1 - u[f]; A, B, C = (c[t[i, j]] for j in range(3)); p = A + (B - A) * u[:, :1] + (C - A) * u[:, 1:]; nn = np.cross(B - A, C - A); nn /= np.linalg.norm(nn, axis=1, keepdims=True) + 1e-20; ok = p[:, 2] > .003
        P.append(p[ok]); N.append(nn[ok]); idx.append(np.full(ok.sum(), k)); cls.append(kinds[mi[i]][ok]); at.append(np.tile(q, (ok.sum(), 1)))
    P, N, idx, cls, at = (np.concatenate(x) for x in (P, N, idx, cls, at)); T.cycles(int(o.get("spp", 384))); e = .0015
    # the open plate: smooth function of the direction
    k = 4000; z = 1 - (np.arange(k) + .5) / k * 2; ph = np.arange(k) * 2.39996; q = np.sqrt(1 - z * z); D = np.stack([q * np.cos(ph), q * np.sin(ph), z], 1); [setattr(ob, "hide_render", True) for ob in got.values()]
    ob, w, h = T.probes(D * [0, 0, 0] + [half * .3, half * .3, .5], D, .003); Q = T.bake(ob, w, h).reshape(-1, 3)[:k].astype(float); T.remove(ob); X = lambda D: np.stack([np.ones(len(D)), *D.T, D[:, 0] * D[:, 1], D[:, 1] * D[:, 2], D[:, 0] * D[:, 2], D[:, 2] ** 2, D[:, 0] ** 2 - D[:, 1] ** 2, D[:, 2] ** 3, D[:, 2] ** 4], 1); co = np.linalg.lstsq(X(D), Q, rcond=None)[0]; print("open plate: up", (X(np.array([[0, 0, 1.0]])) @ co).round(4), "side", (X(np.array([[1.0, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]])) @ co).mean(0).round(4), "down", (X(np.array([[0, 0, -1.0]])) @ co).round(4), "error", np.abs(X(D) @ co - Q).mean().round(5)); np.save(os.path.join(OUT, "_plate.npy"), co)
    [setattr(ob, "hide_render", False) for ob in got.values()]; W = P + at; half_ = len(W); ob, w, h = T.probes(np.concatenate([W + N * e, W - N * e]), np.concatenate([N, -N]), .0015); L = T.bake(ob, w, h).reshape(-1, 3)[:2 * half_, 1].reshape(2, -1).astype(float); f0, f1 = (X(N) @ co)[:, 1], (X(-N) @ co)[:, 1]
    for k, n in enumerate(names):
        j = idx == k; fr, ba = np.clip(L[0, j] / f0[j], 0, 1.5), np.clip(L[1, j] / f1[j], 0, 1.5); np.savez_compressed(os.path.join(OUT, n + ".npz"), p=P[j].astype(np.float32), n=N[j].astype(np.float32), front=fr.astype(np.float32), back=ba.astype(np.float32), cls=cls[j]); both = (L[0, j] + L[1, j]) / (f0[j] + f1[j]); l = cls[j] == 0; print(f"{n:16s} {lod[n]} leaves {both[l].mean() if l.any() else -1:.3f}  bark or stone (outside) {fr[~l].mean() if (~l).any() else -1:.3f}", flush=True)
