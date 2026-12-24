"""Step 7: the lamps.

Coloured lenses (tail lamps, front indicators, number plate lamps): chambers and bulbs stand behind them only in the film. The game gets what one sees through the lens as the colour of the lens, for an eye some metres behind or in front of the car:
once with the lamps off under the film's sky, without the mirror image on the front of the lens, which the game adds; once in the dark with every lamp on. Head and spot lamps have real bowls and bulbs in the game; those get their light seen from far ahead.
Reads source.npz, charts.npz, atlas.npz, ref/sky.exr (out_ref.py -- what=sky), writes lamp_off.exr (radiance of the lenses under that sky, divided by the light that falls on them) and lamp_on.exr (radiance in the units of the film).
    blender -b --python pipeline/car/out_lamps.py -- size=4096 spp=256"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
import bpy
from mathutils import Matrix, Vector

o_ = args(size=4096, spp=256, clear=0); S = int(o_["size"]); scene = open_car(); s, z = np.load(path("source.npz")), np.load(path("charts.npz")); uv = np.load(path("atlas.npz"))["uv"] * [1, -1] + [0, 1]; names = [str(n) for n in s["names"]]; M = len(s["T"]); game = np.full((M, 3, 2), -9.0, np.float32); k = (z["role"] == 0) & (z["src"] >= 0); game[z["src"][k]] = uv[k]; turned = z["turned"]
T, CN, V, obj, mi = s["T"].copy(), s["CN"].copy(), s["V"], s["obj"], s["mi"]; T[turned] = T[turned][:, ::-1]; CN[turned] = -CN[turned][:, ::-1]; game[turned & ~np.isin(np.arange(M), z["src"][k])] = -9; mats = [bpy.data.materials[str(n)] for n in s["mats"]]; bn = [base_name(n) for n in names]


def take(name, test):
    """The film's objects of one kind as a single object with the atlas coordinates; the originals go."""
    ids = [i for i in range(len(names)) if test(i)]; k = np.isin(obj, ids); [Mat(mats[i]).restore() for i in np.unique(mi[k])]
    for i in ids: bpy.data.objects.remove(bpy.data.objects[names[i]])
    o = build(name, V, T[k], CN[k], {"GAME": game[k]}, mats, mi[k], {"rest": s["rest"], "DEPTH": s["depth"]}); uv_active(o, "GAME"); log(name, len(ids), "objects", int(k.sum()), "triangles", int((game[k][:, 0, 0] > -1).sum()), "of them in the atlas"); return o


mid = [float(V[T[obj == i]][..., 1].mean()) if bn[i].startswith(LENS + BOWL + CLEAR_LENS) else 0 for i in range(len(names))]
FAR = CLEAR_LENS if o_["clear"] else BOWL                                             # clear=1: head and spot lamps as opaque lenses (an atlas without bowls)
JOB = dict(rear=(take("REAR", lambda i: bn[i].startswith(LENS) and mid[i] < 0), (0, -7, 1.7)), front=(take("FRONT", lambda i: bn[i].startswith(LENS) and mid[i] > 0), (0, 7, 1.4)), bowls=(take("BOWLS", lambda i: bn[i].startswith(FAR)), (0, 30, .8)))
cam = bpy.data.objects.new("EYE", bpy.data.cameras.new("EYE")); scene.collection.objects.link(cam); scene.camera = cam
g = bpy.data.materials.new("GROUND"); g.use_nodes = True; g.node_tree.nodes.clear(); a, d = g.node_tree.nodes.new("ShaderNodeOutputMaterial"), g.node_tree.nodes.new("ShaderNodeBsdfDiffuse"); d.inputs[0].default_value = (.12, .12, .12, 1); g.node_tree.links.new(d.outputs[0], a.inputs[0]); build("GROUND", [(-150, -150, 0), (150, -150, 0), (150, 150, 0), (-150, 150, 0)], [(0, 1, 2), (0, 2, 3)], None, None, [g])


WHITE = bpy.data.materials.new("WHITE"); WHITE.use_nodes = True; WHITE.node_tree.nodes.clear(); a, d = WHITE.node_tree.nodes.new("ShaderNodeOutputMaterial"), WHITE.node_tree.nodes.new("ShaderNodeBsdfDiffuse"); d.inputs[0].default_value = (1, 1, 1, 1); WHITE.node_tree.links.new(d.outputs[0], a.inputs[0])


def world(on):
    w = bpy.data.worlds.new("W"); scene.world = w; w.use_nodes = True; nt = w.node_tree; b = next(n for n in nt.nodes if n.type == "BACKGROUND"); b.inputs[1].default_value = float(on)
    if on: t = nt.nodes.new("ShaderNodeTexEnvironment"); t.image = bpy.data.images.load(path("ref", "sky.exr")); t.image.colorspace_settings.name = "Non-Color"; mp, tc = nt.nodes.new("ShaderNodeMapping"), nt.nodes.new("ShaderNodeTexCoord"); mp.inputs["Rotation"].default_value = (0, 0, math.radians(-90)); nt.links.new(tc.outputs["Generated"], mp.inputs[0]); nt.links.new(mp.outputs[0], t.inputs[0]); nt.links.new(t.outputs[0], b.inputs[0])


def emission(m): return next((n for n in m.node_tree.nodes if n.type == "EMISSION" and n.outputs[0].is_linked), None) or next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def switch(m, colour, strength):
    e = emission(m); c, q = (e.inputs["Color"], e.inputs["Strength"]) if e.type == "EMISSION" else (e.inputs["Emission Color"], e.inputs["Emission Strength"])
    if colour:
        for l in list(c.links): m.node_tree.links.remove(l)
        c.default_value = (*colour, 1)
    q.default_value = strength


have = [m for m in bpy.data.materials if m.name.startswith("CAR_EMIT_")]; log("lamp materials", [(m.name, m.get("nominal")) for m in have]); assert len(have) >= 6
# the film never switches the amber and the reversing lamp at the back on: they get the bulbs of the front indicator, white ones for reversing
extra = {"AMBER": ((1, .62, .30), 60.0), "REVERSE": ((1, .86, .66), 60.0)}
log("device", cycles(o_["spp"], 16)); c = scene.cycles; c.glossy_bounces = 12; c.transmission_bounces = 16; c.caustics_reflective = c.caustics_refractive = True; every = {"DIRECT", "INDIRECT", "DIFFUSE", "TRANSMISSION", "EMIT"}
for what in ("off", "on"):
    world(what == "off"); acc = np.zeros((S, S, 4), np.float32)
    for m in have: switch(m, None, 0.0 if what == "off" else 1.0)
    if what == "on":
        for o in [o for o in bpy.data.objects if o.type == "MESH" and o.name.startswith("TAIL_BULB")]:
            for key, (col, st) in extra.items():
                if key in o.name.upper(): m = o.data.materials[0].copy(); o.data = o.data.copy(); o.data.materials[0] = m; switch(m, col, st)
    for name, (ob, eye) in JOB.items():
        if name == "bowls" and what == "off" and not o_["clear"]: continue
        cam.matrix_world = Matrix.Translation(eye); im = image("b", S, alpha=True); bake(ob, im, "COMBINED", int(o_["spp"]), passes=every | ({"GLOSSY"} if name == "bowls" and not o_["clear"] else set()), view="ACTIVE_CAMERA"); a = pixels(im); bpy.data.images.remove(im); m = a[..., 3] > 0
        if what == "off":                                                             # radiance / light on a white surface at the same place = the colour that the game needs
            slots = list(ob.data.materials); [ob.data.materials.__setitem__(i, WHITE) for i in range(len(slots))]; im = image("e", S, alpha=True); bake(ob, im, "DIFFUSE", 64, passes={"DIRECT", "INDIRECT"}); e = pixels(im); bpy.data.images.remove(im); [ob.data.materials.__setitem__(i, q) for i, q in enumerate(slots)]; a[..., :3] /= np.maximum(e[..., :3].mean(-1, keepdims=True), .02)
        acc[m] = a[m]; log(what, name, "mean", a[m][:, :3].mean(0).round(3), "max", a[m][:, :3].max(0).round(2))
    save_exr(path(f"lamp_{what}.exr"), acc)
