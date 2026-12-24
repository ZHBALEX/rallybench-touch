"""Set `under`, step 3: light. Bakes on the atlas of under_build.py, in Blender with Cycles:

    FILM_DIR=... BUILD_DIR=... blender -b --python pipeline/car/under_bake.py -- samples=512

light.npy  share of a white sky that reaches the place, bounces included, over a ground as dark as a wet road (the light maps of the outside are made the same way); the parts that hide a draw are taken away, all others stay
near.npy   openness within 4 cm: there dirt gathers
spray.npy  how freely water and mud from below and ahead (tail: from behind) reach the place while bumpers and bonnet are still on"""
import json, os, re, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
import bpy
from under_mats import MATS, MUD_WET

o_ = args(samples=512, size=2048, what="light,near,spray"); D = os.path.join(os.environ["BUILD_DIR"], "under"); S = int(o_["size"]); sc = bpy.context.scene
for x in list(bpy.data.objects): bpy.data.objects.remove(x)
skin = np.load(D + "/skin.npz"); SN = [re.sub(r"\.\d+$", "", str(n)) for n in skin["names"]]; m = np.load(D + "/mesh.npz"); J = json.load(open(D + "/charts.json")); CH = J["charts"]
draw, twin, mats = np.array([c["draw"] for c in CH]), np.array([c["twin"] >= 0 for c in CH]), sorted(MATS); mi = np.array([mats.index(c["mat"]) for c in CH])
# parts of the film's car that are away, per bake
FRONT, BONNET, POD, REAR = r"BUMPER_F_|FRONT_LIP|DUCT_FUNNEL|DUCT_VOID|SHEET_|GAP_BUMPER_F", r"BONNET|PIN_|VENT_|WASHER_JET|GAP_BONNET|fast_rivet|BADGE", r"AUX_", r"BUMPER_R_|REAR_FOG|GAP_BUMPER_R"
WHOLE = r"BAY_BLOCK|RADIATOR|INTERCOOLER|GLASS_"
GROUPS = (("nose bay pod_in", f"{FRONT}|{BONNET}|{POD}", 1), ("tail", REAR, 1), ("bonnet_in", ".", 0), ("scoop_in spoiler_in skirt_in_l skirt_in_r mirror_in_l mirror_in_r", r"ROOF_SCOOP|SCOOP_|SPOILER_|fast_button|fast_cap|SKIRT_|MIRROR_SHELL|MIRROR_GLASS", 1))
WHITE, BLUE = re.compile(r"WING_|BONNET|NOSE_CARRIER|DOOR|BUMPER_F|MIRROR_SHELL"), re.compile(r"MONO|HATCH|BUMPER_R|ROOF|SKIRT")


def plain(name, c, metal=0.0, rough=.6):
    q = bpy.data.materials.new(name); q.use_nodes = True; b = q.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Metallic"].default_value = metal; b.inputs["Roughness"].default_value = max(rough, .25); return q


OWN = [plain(n, MATS[n][0], MATS[n][2], MATS[n][1]) for n in mats]; SKIN = [plain("s0", (.60, .58, .53)), plain("s1", (.015, .035, .10)), plain("s2", (.03, .03, .03))]


def car(gone):
    """The film's car without the objects whose names match."""
    rx = re.compile(f"^({gone}|{WHOLE})"); keep = [i for i, n in enumerate(SN) if not rx.match(n)]; k = np.isin(skin["O"], keep); c = np.array([0 if WHITE.match(n) else 1 if BLUE.match(n) else 2 for n in SN])[skin["O"][k]]; return build("car", skin["V"], skin["T"][k], None, None, SKIN, c) if k.any() else None


def under(draws, back=False):
    """Own draws; the second sides share their texels with the front and are kept apart."""
    k = np.isin(draw[m["C0"]], draws) & (twin[m["C0"]] == back); T = m["I0"][k]; uv = m["uv"][T].copy(); uv[..., 1] = 1 - uv[..., 1]; return build("back" if back else "under", m["V"], T, m["N"][T], None if back else dict(uv=uv), OWN, mi[m["C0"][k]]) if k.any() else None


def world(spray=0):
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes["Background"]; bg.inputs[0].default_value = (1, 1, 1, 1)
    if spray:          # from below, and flat from ahead or behind
        N, L = nt.nodes, nt.links; g = N.new("ShaderNodeTexCoord"); s = N.new("ShaderNodeSeparateXYZ"); L.new(g.outputs["Generated"], s.inputs[0])
        def calc(op, a, b): n = N.new("ShaderNodeMath"); n.operation = op; n.use_clamp = op != "MULTIPLY"; [L.new(v, n.inputs[i]) if hasattr(v, "node") else setattr(n.inputs[i], "default_value", v) for i, v in enumerate((a, b))]; return n.outputs[0]
        ahead = calc("SUBTRACT", calc("MULTIPLY", s.outputs[1], 2.0 * spray), .7); low = calc("SUBTRACT", .55, calc("MULTIPLY", s.outputs[2], 2.5)); L.new(calc("MULTIPLY", low, calc("ADD", ahead, .45)), bg.inputs[1])
    return w


def run(kind, draws, gone, ground, spray=0, samples=64, distance=None, bounces=4):
    for x in list(bpy.data.objects): bpy.data.objects.remove(x)
    cycles(samples, bounces); w = world(spray); u = under(draws); under(draws, True); car(gone); uv_active(u, "uv")
    if distance: w.light_settings.distance = distance
    if draws == ["bonnet_in"]: k = np.isin(skin["O"], [i for i, n in enumerate(SN) if n == "BONNET"]); build("skin", skin["V"], skin["T"][k], None, None, SKIN, np.zeros(k.sum(), int))
    if ground: build("ground", [(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [(0, 1, 2), (0, 2, 3)], None, None, [plain("g", (.12, .12, .12), 0, 1)])
    im = image("im", S); bake(u, im, "AO" if distance else "DIFFUSE", samples, 0, None if distance else {"DIRECT", "INDIRECT"}); a = pixels(im); bpy.data.images.remove(im); return a


for what in o_["what"].split(","):
    out = np.zeros((S, S, 4), np.float32)
    for draws, gone, ground in GROUPS:
        draws = draws.split()
        if what == "light": a = run("light", draws, gone, ground, samples=int(o_["samples"]), bounces=5)
        elif what == "near": a = run("near", draws, gone, 0, samples=128, distance=.04)
        else: a = run("spray", draws, "none", 0, -1 if draws[0] == "tail" else 1, samples=128, bounces=0) if draws[0] != "bonnet_in" else None
        if a is not None: k = a[..., 3] > 0; out[k] = a[k]; log(what, draws[0], "texels", int(k.sum()), "mean", round(float(a[k][:, 0].mean()), 3))
    np.save(f"{D}/{what}.npy", out[..., (0, 3)].astype(np.float16))
