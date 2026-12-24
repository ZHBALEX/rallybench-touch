"""Step 6: light transport of the 24 lobes of ARCHITECTURE.md for the outside of the car, and the shade of the car on the ground.

The car stands on an endless grey ground (albedo .12), all colours are replaced by their brightness, the real cabin and the driver stand behind the glass as a dark body. Every texel gets irradiance / pi, all bounces.
The four wheels share two meshes, so their light is the mean over front and rear axle and over eight positions of the turning wheel.
Reads source.npz, charts.npz, atlas.npz, writes prt_<part>_<k>.exr (three lobes in R G B, k = 0...7; k = 8: a world of radiance 1 as a check) and ground_ao.exr. part = body | wheel.
    blender -b --python pipeline/car/out_light.py -- size=2048 spp=256 part=body lobes=0,1,2,3,4,5,6,7,8"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
import bpy

o_ = args(size=2048, spp=256, part="body", lobes="0,1,2,3,4,5,6,7,8", bounces=8, seed=0, tag="", turns=8); S = int(o_["size"]); HUB = {"wheel_fl": (-.78, 1.23, .325), "wheel_fr": (.78, 1.23, .325), "wheel_rl": (-.78, -1.23, .325), "wheel_rr": (.78, -1.23, .325)}; GROUND = (-2.25, 2.25, -3.35, 3.35)


def lobe_picture(ids, w=1024, h=512):
    """Equirectangular picture of up to three lobes; None = white."""
    im = bpy.data.images.new("lobes", w, h, float_buffer=True, is_data=True); a = np.ones((h, w, 4), np.float32)
    if ids is not None:
        x, y = np.meshgrid((np.arange(w) + .5) / w, (np.arange(h) + .5) / h); az = np.degrees((x - .25) * 2 * math.pi); el = np.degrees(math.pi / 2 - (1 - y) * math.pi); a[..., :3] = 0
        for c, i in enumerate(ids):
            j, b = i % 8, i // 8; d = np.abs((az - 45 * j + 180) % 360 - 180); A = np.cos(np.pi / 2 * np.minimum(d / 45, 1)) ** 2; t0, t1 = np.clip((el + 25) / 33, 0, 1), np.clip((el - 8) / 37, 0, 1); a[..., c] = A * (np.cos(np.pi / 2 * t0) ** 2, np.where(el < 8, np.sin(np.pi / 2 * t0) ** 2, np.cos(np.pi / 2 * t1) ** 2), np.sin(np.pi / 2 * t1) ** 2)[b]
    im.pixels.foreach_set(a.ravel()); im.update(); return im


def set_world(im):
    w = bpy.context.scene.world or bpy.data.worlds.new("W"); bpy.context.scene.world = w; w.use_nodes = True; nt = w.node_tree; nt.nodes.clear(); o, b, t = nt.nodes.new("ShaderNodeOutputWorld"), nt.nodes.new("ShaderNodeBackground"), nt.nodes.new("ShaderNodeTexEnvironment"); t.image = im; t.interpolation = "Linear"; nt.links.new(t.outputs[0], b.inputs[0]); nt.links.new(b.outputs[0], o.inputs[0]); w.cycles.sampling_method = "MANUAL"; w.cycles.sample_map_resolution = 1024


def grey(name, a): m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); o, d = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeBsdfDiffuse"); d.inputs[0].default_value = (a, a, a, 1); nt.links.new(d.outputs[0], o.inputs[0]); return m


def to_grey(q):
    """Film material -> diffuse with the brightness of its base colour, smooth (the game adds the bump from the normal map); panes let 87 % through where they are clean."""
    N, L = q.nt.nodes, q.nt.links; n = q.m.name; d = N.new("ShaderNodeBsdfDiffuse"); L.new(d.outputs[0], q.out.inputs[0]); clear = n in ("CAR_GLASS", "CAR_LENS"); v = .09 if n == "CAR_GLASS" else .2 if clear else .35 if n.startswith("CAR_LENS") else q.val("Base Color")
    if hasattr(v, "links"): bw = N.new("ShaderNodeRGBToBW"); L.new(v, bw.inputs[0]); L.new(bw.outputs[0], d.inputs[0])
    else: v = v if isinstance(v, float) else .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; d.inputs[0].default_value = (v, v, v, 1)
    f = q.dirt if clear else q.val("Alpha") if n == "CAR_DECAL" else None
    if f is not None: t, m = N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeMixShader"); g = .87 if n == "CAR_GLASS" else .93 if clear else 1.0; t.inputs[0].default_value = (g, g, g, 1); L.new(f, m.inputs[0]); L.new(t.outputs[0], m.inputs[1]); L.new(d.outputs[0], m.inputs[2]); L.new(m.outputs[0], q.out.inputs[0])


# ---------------------------------------------------------------- the scene
scene = open_car(); s, z = dict(np.load(path("source.npz"))), dict(np.load(path("charts.npz"))); uv = np.load(path("atlas.npz"))["uv"] * [1, -1] + [0, 1]; names = [str(n) for n in z["names"]]; node = np.array([str(n) for n in z["nodes"]]); mats = [bpy.data.materials[str(n)] for n in z["mats"]]; M = len(s["T"]); OUT = -9.0
for m in mats: to_grey(Mat(m))
turned = z["turned"].copy(); first = np.searchsorted(s["obj"], np.arange(len(s["names"]) + 1))
for i, j in z["twins"]: turned[first[j]:first[j + 1]] = turned[first[i]:first[i + 1]]
T, CN = s["T"].copy(), s["CN"].copy(); T[turned] = T[turned][:, ::-1]; CN[turned] = -CN[turned][:, ::-1]; UVs = {k: s["uv_" + k].copy() for k in ("ATLAS", "METRIC", "UVMap")}
for u in UVs.values(): u[turned] = u[turned][:, ::-1]
game = np.full((M, 3, 2), OUT, np.float32); k0 = (z["role"] == 0) & (z["src"] >= 0); game[z["src"][k0]] = uv[k0]; twin = np.full((M, 3, 2), OUT, np.float32)
for i, j in z["twins"]: twin[first[j]:first[j + 1]] = game[first[i]:first[i + 1]]
bn = np.array([base_name(n) for n in names[:len(s["names"])]]); gone = np.array([n.startswith(LAMP_INSIDE + ("MUDFLAP", "INTAKE_MESH", "DUCT_MESH", "txt_", "CALTEXT", "DEMISTER")) for n in bn]); pane = np.array([n.startswith(("GLASS_", "DECAL_")) for n in bn]); keep = ~gone[s["obj"]] & (~pane[s["obj"]] | (game[:, 0, 0] > OUT))
new = (z["role"] == 0) & (z["src"] < 0); nv = len(s["V"]); V = np.vstack([s["V"], z["V"]]); rest = np.vstack([s["rest"], z["rest"]]); depth = np.append(s["depth"], z["depth"]); T = np.vstack([T[keep], z["T"][new] + nv]); CN = np.concatenate([CN[keep], z["CN"][new]]); mi = np.append(s["mi"][keep], z["mi"][new]); obj = np.append(s["obj"][keep], z["obj"][new]); game = np.concatenate([game[keep], uv[new]]).astype(np.float32); twin = np.concatenate([twin[keep], np.full((new.sum(), 3, 2), OUT, np.float32)]); UVs = {k: np.concatenate([u[keep], z["uv_" + k][new]]) for k, u in UVs.items()}
for o in list(bpy.data.objects): bpy.data.objects.remove(o)
inner = interior(); dark = grey("DARK", .07)
for o in inner:
    if any(m and any(k in m.name.upper() for k in ("GLASS", "VISOR", "DROP", "WATER")) for m in o.data.materials): o.hide_render = True; continue
    o.data.materials.clear(); o.data.materials.append(dark)
floor = build("GROUND", [(-150, -150, 0), (150, -150, 0), (150, 150, 0), (-150, 150, 0)], [(0, 1, 2), (0, 2, 3)], None, None, [grey("GROUND", .12)]); wheel = np.char.startswith(node, "wheel_")[obj]; log("light mesh", len(T), "triangles; device", cycles(o_["spp"], int(o_["bounces"]))); scene.cycles.seed = int(o_["seed"])


def bake_lobes(name, jobs):
    """jobs: functions that build the object to bake; the mean of all is saved."""
    ks = [int(q) for q in o_["lobes"].split(",")]; acc = {k: 0 for k in ks}
    for i, job in enumerate(jobs):
        ob = job(); uv_active(ob, "GAME")
        for k in ks:
            im = lobe_picture([k * 3, k * 3 + 1, k * 3 + 2] if k < 8 else None); set_world(im); t = image("t", S, alpha=True); scene.cycles.seed = int(o_["seed"]) + i * 10 + k; bake(ob, t, "DIFFUSE", max(1, int(o_["spp"] / len(jobs))), passes={"DIRECT", "INDIRECT"}); acc[k] = acc[k] + pixels(t) / len(jobs); bpy.data.images.remove(t); bpy.data.images.remove(im)
        me = ob.data; bpy.data.objects.remove(ob); bpy.data.meshes.remove(me); log(name, "position", i + 1, "of", len(jobs))
    for k, a in acc.items(): save_exr(path(f"prt_{name}{o_['tag']}_{k}.exr"), a); log(name, "picture", k, "mean of covered", a[a[..., 3] > .5][:, :3].mean(0).round(4))


if o_["part"] == "body": bake_lobes("body", [lambda: build("LIGHT", V, T, CN, {"GAME": np.where(wheel[:, None, None], OUT, game), **UVs}, mats, mi, {"rest": rest, "DEPTH": depth})])
if o_["part"] == "wheel":
    # around the wheels the reduced mesh of the car with the brightness of its colours is enough; the wheels themselves are the full ones
    for o in inner: o.hide_render = True
    q = np.load(path("mesh.npz")); k = ~np.char.startswith(q["nodes"], "wheel_")[q["O0"]]; I = q["I0"][k]; b = load_img(path("bake_base.exr")); c = np.clip(q["uv"] * b.shape[0], 0, b.shape[0] - 1).astype(int); lum = b[c[:, 1], c[:, 0], :3] @ [.2126, .7152, .0722]
    g = grey("CAR", .3); a = g.node_tree.nodes.new("ShaderNodeAttribute"); a.attribute_name = "lum"; g.node_tree.links.new(a.outputs["Fac"], next(n for n in g.node_tree.nodes if n.type == "BSDF_DIFFUSE").inputs[0]); build("AROUND", q["V"], I, None, None, [g], None, {"lum": lum})
    vn = np.full(len(V), "", "U8"); vn[T[wheel].ravel()] = np.repeat(node[obj[wheel]], 3); used = np.unique(T[wheel]); new_ = np.full(len(V), -1); new_[used] = np.arange(len(used)); Tw = new_[T[wheel]]; N8 = int(o_["turns"])

    def turned_wheel(i, g):
        a = 2 * math.pi * (i + .13 * i / N8) / N8; c, sn = math.cos(a), math.sin(a); W, R = V[used].copy(), CN[wheel].copy(); R = np.stack([R[..., 0], R[..., 1] * c - R[..., 2] * sn, R[..., 1] * sn + R[..., 2] * c], -1)
        for n, h in HUB.items(): k = vn[used] == n; q = W[k] - np.array(h); W[k] = np.stack([q[:, 0], q[:, 1] * c - q[:, 2] * sn, q[:, 1] * sn + q[:, 2] * c], 1) + np.array(h)
        return build("LIGHT", W, Tw, R, {"GAME": g[wheel], **{k: u[wheel] for k, u in UVs.items()}}, mats, mi[wheel], {"rest": rest[used], "DEPTH": depth[used]})
    bake_lobes("wheel", [lambda i=i, g=g: turned_wheel(i, g) for i in range(N8) for g in (game, twin)])
if o_["part"] == "ground":
    x0, x1, y0, y1 = GROUND; build("LIGHT", V, T, CN, {"GAME": game, **UVs}, mats, mi, {"rest": rest, "DEPTH": depth}); bpy.data.objects.remove(floor); g = build("SPOT", [(x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0)], [(0, 1, 2), (0, 2, 3)], None, {"GAME": np.array([[(0, 0), (1, 0), (1, 1)], [(0, 0), (1, 1), (0, 1)]])}, [grey("GROUND", .12)]); set_world(lobe_picture(None)); t = image("g", 512, alpha=True); bake(g, t, "DIFFUSE", int(o_["spp"]), passes={"DIRECT", "INDIRECT"}); a = pixels(t)[..., :1]; save_exr(path("ground_ao.exr"), a); log("ground", a.min(), a.max(), "border", a[0].mean(), a[:, 0].mean())
