"""The three joined meshes of the inside of the car (from in_export.py and in_atlas.py) as Blender objects with the patched materials of the film."""
import json, sys, numpy as np, bpy, in_scene as I, in_mats as X
from in_scene import OUT, log


def put(me, name, kind, domain, data): a = me.attributes.new(name, kind, domain); a.data.foreach_set("vector" if kind == "FLOAT_VECTOR" else "value", np.ascontiguousarray(data, "f4").ravel()); return a


def build(s, atlas=True, patched=True, drop=()):
    """-> (object, list of output switches). uv layer `atlas`; triangles that are never seen lie outside the picture."""
    d = dict(np.load(f"{OUT}/src_{s}.npz")); q = json.load(open(f"{OUT}/src_{s}.json")); z = dict(np.load(f"{OUT}/atlas_{s}.npz")) if atlas else {}; out = [i for i, o in enumerate(q["objects"]) if o["name"] in drop]
    if out: keep = ~np.isin(d["OBJ"], out); F0 = len(keep); d = {k: v[keep] if k in ("T", "N", "UV", "UV2", "OBJ", "MAT", "TURN") else v for k, v in d.items()}; z = {k: v[keep] if len(v) == F0 else v for k, v in z.items()}          # objects that are left out (their points stay, that does not matter)
    T = d["T"].astype("i4"); N = d["N"].astype("f4") / 32767; UV = d["UV"]; UV2 = d["UV2"] if "UV2" in d else None; V = len(d["P"]); F = len(T); ob = d["OBJ"]; A = None
    if atlas:
        f = z["flip"]; A = z["uv"].copy(); T = T.copy(); T[f] = T[f][:, ::-1]; N[f] = -N[f][:, ::-1]; UV = UV.copy(); UV[f] = UV[f][:, ::-1]
        if UV2 is not None: UV2 = UV2.copy(); UV2[f] = UV2[f][:, ::-1]
    me = bpy.data.meshes.new("IN_" + s); me.vertices.add(V); me.vertices.foreach_set("co", d["P"].ravel()); me.loops.add(F * 3); me.loops.foreach_set("vertex_index", T.ravel()); me.polygons.add(F); me.polygons.foreach_set("loop_start", np.arange(0, F * 3, 3, "i4")); me.polygons.foreach_set("material_index", d["MAT"].astype("i4"))
    u = me.uv_layers.new(name="UVMap", do_init=False); u.uv.foreach_set("vector", UV.ravel()); u.active_render = True
    if UV2 is not None: me.uv_layers.new(name="mask", do_init=False).uv.foreach_set("vector", UV2.ravel())
    if atlas: A[..., 1] = 1 - A[..., 1]; A[z["chart"] < 0] = -9; me.uv_layers.new(name="atlas", do_init=False).uv.foreach_set("vector", A.ravel())
    M = np.array([o["matrix"] for o in q["objects"]], "f8")[:, :3, :3]; on = np.empty((F, 3, 3), "f4")
    for i in np.unique(ob): k = ob == i; on[k] = N[k] @ M[i].astype("f4")
    on /= np.maximum(np.linalg.norm(on, axis=2, keepdims=True), 1e-9); put(me, "on", "FLOAT_VECTOR", "CORNER", on); put(me, "oc", "FLOAT_VECTOR", "POINT", d["L"]); put(me, "obj", "FLOAT", "FACE", ob); put(me, "ornd", "FLOAT", "FACE", np.array([o["random"] for o in q["objects"]], "f4")[ob]); put(me, "turned", "FLOAT", "FACE", ((z["flip"] if atlas else np.zeros(F, bool)) ^ np.array([bool(o.get("back")) for o in q["objects"]])[ob]).astype("f4"))
    for k in d:
        if k.startswith("A_"): put(me, k[2:], "FLOAT_VECTOR" if d[k].ndim == 2 else "FLOAT", "POINT", d[k])
    me.update(calc_edges=True); me.polygons.foreach_set("use_smooth", np.ones(F, bool)); me.normals_split_custom_set(N.reshape(-1, 3))
    names = {}                                                                                # attribute names per material
    for o in q["objects"]:
        for m in o["mats"]: names.setdefault(m, {}).update({a: b for a, b in o["attrs"]})
    sw = []
    for m in q["materials"]:
        src = bpy.data.materials.get(m) if m else None
        if src is None: src = bpy.data.materials.new("IN_none"); src.use_nodes = True
        c = X.patch(src, names.get(m, {})) if patched else src.copy(); me.materials.append(c); sw.append(X.prepare(c)); sw[-1]["name"] = m
    o = bpy.data.objects.new("IN_" + s, me); bpy.context.scene.collection.objects.link(o); log("joined", s, V, "points", F, "triangles"); return o, sw


def replace(S, sets, **k):
    """Removes the single objects of these sets and puts the joined meshes in their place -> {set: (object, switches)}"""
    R = {s: build(s, **k) for s in sets}
    for s in sets: bpy.data.batch_remove([o for o in S[s]])
    return R


def gpu(samples=16):
    sc = bpy.context.scene; sc.render.engine = "CYCLES"; p = bpy.context.preferences.addons["cycles"].preferences; kind = "METAL" if sys.platform == "darwin" else "OPTIX"; p.compute_device_type = kind; p.get_devices(); [setattr(d, "use", d.type == kind) for d in p.devices]; c = sc.cycles; c.device = "CPU" if "dev=cpu" in sys.argv else "GPU"; c.samples = samples; c.use_adaptive_sampling = False; c.use_denoising = False; c.pixel_filter_type = "BOX"; c.filter_width = 1.0
    sc.render.use_persistent_data = True; sc.view_settings.view_transform = "Raw"; sc.render.dither_intensity = 0; return sc
