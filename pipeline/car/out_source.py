"""Step 1: all 506 objects of the film car as one triangle soup in car space, and what of it can be seen.

Writes BUILD_DIR/car_out/source.npz: V rest depth (per vertex), T CN mi obj uv_* (per triangle), seen (per triangle: how much of the sphere around the car is open in front of / behind it), names, nodes, materials.
    blender -b --python pipeline/car/out_source.py"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
import bpy

o_ = args(samples=24); open_car(); A = dict(V=[], rest=[], depth=[], T=[], CN=[], mi=[], obj=[]); U = {k: [] for k in ("ATLAS", "METRIC", "UVMap")}; names, nodes, mats, nv = [], [], [], 0
for o in bpy.data.objects:
    if o.type != "MESH": continue
    q = read_object(o)
    if q is None: continue
    m = len(q["T"]); g = []
    for n in q["mats"]:
        if n not in mats: mats.append(n)
        g.append(mats.index(n))
    A["V"].append(q["V"]); A["rest"].append(q["rest"]); A["depth"].append(q["depth"]); A["T"].append(q["T"] + nv); A["CN"].append(q["CN"]); A["mi"].append(np.array(g)[q["mi"]]); A["obj"].append(np.full(m, len(names))); nv += len(q["V"])
    for k in U: U[k].append(q["uv"].get(k, np.zeros((m, 3, 2), np.float32)))
    names.append(o.name); nodes.append(node_of(o.name, o.parent.name if o.parent else ""))
A = {k: np.concatenate(v) for k, v in A.items()}; U = {k: np.concatenate(v) for k, v in U.items()}; M = len(A["T"]); obj = A["obj"]; log(len(names), "objects", M, "triangles", len(A["V"]), "vertices", len(mats), "materials")

# ---- visibility: one texel per triangle, two ambient occlusion lookups (front, back) with everything that is opaque in the way
bs = np.array([base_name(n) for n in names]); drop = np.array([n.startswith(LAMP_INSIDE) for n in bs]); glass = np.array([n.startswith(GLASS) or n.startswith("DECAL_") for n in bs])
for o in list(bpy.data.objects):
    if o.type == "MESH" and base_name(o.name).startswith(LAMP_INSIDE + GLASS + ("DECAL_",)): o.hide_render = True
inside = interior(); log(len(inside), "objects inside")
for o in inside:
    if any(m and any(k in m.name for k in ("Glass", "VISOR", "GLASS")) for m in o.data.materials): o.hide_render = True
W = int(np.ceil(np.sqrt(M) / 64) * 64); i = np.arange(M); c = np.stack([i % W, i // W], 1)[:, None] + np.array([[.1, .1], [1.3, .1], [.1, 1.3]])[None]; uv = np.stack([c[..., 0] / W, 1 - c[..., 1] / W], -1)


def ao(n, l):
    s = []
    for sg in (1, -1):
        g = n.new("ShaderNodeNewGeometry"); v = n.new("ShaderNodeVectorMath"); v.operation = "SCALE"; v.inputs["Scale"].default_value = sg; l.new(g.outputs["Normal"], v.inputs[0]); a = n.new("ShaderNodeAmbientOcclusion"); a.samples = 16; a.inputs["Distance"].default_value = 60; l.new(v.outputs[0], a.inputs["Normal"]); s.append(a.outputs["AO"])
    k = n.new("ShaderNodeCombineColor"); l.new(s[0], k.inputs[0]); l.new(s[1], k.inputs[1]); return k.outputs[0]


# the test object lies in the same place as the film's own objects: those are hidden, it blocks the light itself
for o in list(bpy.data.objects):
    if o.type == "MESH" and o not in inside: o.hide_render = True
solid = ~(drop | glass)[obj]; ob = build("PROBE", A["V"], A["T"][solid], A["CN"][solid], {"TRI": uv[solid]}, [flat_material("AO", ao)]); uv_active(ob, "TRI"); log("device", cycles(o_["samples"])); im = image("vis", W); bake(ob, im); seen = np.zeros((M, 2), np.float32); px = pixels(im).reshape(-1, 4)[:M, :2]; seen[solid] = px[solid]
if glass.any():                                                                  # panes see everything that is not themselves
    k = glass[obj]; og = build("PROBE_GLASS", A["V"], A["T"][k], A["CN"][k], {"TRI": uv[k]}, [flat_material("AO2", ao)]); uv_active(og, "TRI"); im = image("vis2", W); bake(og, im); seen[k] = pixels(im).reshape(-1, 4)[:M, :2][k]
log("visible from the front", int((seen[:, 0] > .004).sum()), "from behind", int(((seen[:, 1] > .004) & (seen[:, 0] <= .004)).sum()), "nowhere", int((seen.max(1) <= .004).sum()))
np.savez(path("source.npz"), **{k: (v.astype(np.float32) if v.dtype == float else v) for k, v in A.items()}, seen=seen, names=np.array(names), nodes=np.array(nodes), mats=np.array(mats), **{"uv_" + k: v for k, v in U.items()}); log("saved")
