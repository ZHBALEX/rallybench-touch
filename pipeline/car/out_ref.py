"""Proof: the views of test/car_out.html rendered by Cycles from the film's own car, and the sky for both.

    blender -b --python pipeline/car/out_ref.py -- what=sky                                  sky.exr and car_out_sky.ts (small picture of the film's sky for the test page)
    blender -b --python pipeline/car/out_ref.py -- what=base,nrm,lit cams=34,rear spp=64     ref_<view>_<cam>.exr
base, nrm: the inputs of the film's materials, seen directly. lit: the film's materials under that sky on a ground of albedo .12, lamps off (what=lamps: on)."""
import base64, json, os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
import bpy
from mathutils import Matrix, Vector

o_ = args(what="base,nrm,lit", cams="34,r34,side,front,rear,wheel,top,hero", spp=64, w=1280, h=720, inside=1); WHAT = o_["what"].split(","); REF = path("ref"); os.makedirs(REF, exist_ok=True); scene = open_car(); CAMS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "test", "car_out_cams.json"))) if not os.path.exists(path("cams.json")) else json.load(open(path("cams.json")))
r = scene.render; r.image_settings.file_format = "OPEN_EXR"; r.image_settings.color_depth = "16"; scene.view_settings.view_transform = "Raw" if "Raw" in [q.identifier for q in type(scene.view_settings).bl_rna.properties["view_transform"].enum_items] else "Standard"; r.resolution_percentage = 100; r.film_transparent = False; r.use_compositing = False; r.use_sequencer = False


def camera(name, loc, target, fov): c = bpy.data.cameras.new(name); o = bpy.data.objects.new(name, c); scene.collection.objects.link(o); o.matrix_world = Matrix.Translation(loc) @ (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_matrix().to_4x4(); c.sensor_fit = "HORIZONTAL"; c.angle = math.radians(fov); c.clip_start = .01; c.clip_end = 1000; scene.camera = o; return o


def shoot(p): r.filepath = p; bpy.ops.render.render(write_still=True); log(os.path.basename(p))


if "sky" in WHAT:
    import env_scene
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    env_scene.sky(); cycles(64, 0); c = camera("SKY", (0, 0, 1), (0, 1, 1), 60); c.data.type = "PANO"; (c.data if hasattr(c.data, "panorama_type") else c.data.cycles).panorama_type = "EQUIRECTANGULAR"; r.resolution_x, r.resolution_y = 256, 128; shoot(os.path.join(REF, "sky.exr")); a = np.maximum(load_img(os.path.join(REF, "sky.exr"))[..., :3], 0)
    e = np.ceil(np.log2(np.maximum(a.max(-1), 1e-9))); m = np.clip(np.round(a / 2.0 ** (e - 8)[..., None]), 0, 255); b = np.concatenate([m, (e + 128)[..., None]], -1).astype(np.uint8); t = base64.b64encode(b.tobytes()).decode()
    open(path("car_out_sky.ts"), "w").write(f"/** The sky of the film as a small picture (made by pipeline/car/out_ref.py): equirectangular, middle column = ahead, bytes r g b e, value = rgb * 2^(e - 136). */\nexport const SKY = {{ w: 256, h: 128, data: '{t}' }};\n"); log("sky mean", a.mean((0, 1)).round(3), "max", a.max())
    if len(WHAT) == 1: sys.exit()
# ---------------------------------------------------------------- the car with its inside
import car_rig
car_rig.lights(head=0, aux=0, tail=0, brake=0) if "lamps" not in WHAT else car_rig.lights(head=1, aux=1, tail=1, brake=0); body = [o for o in bpy.data.objects if o.type == "MESH"]; inner = interior() if o_["inside"] else []; bpy.context.view_layer.update(); r.resolution_x, r.resolution_y = int(o_["w"]), int(o_["h"])
M = [Mat(m, rest=False) for m in {q for o in body for q in o.data.materials if q} if m.use_nodes and any(n.type == "BSDF_PRINCIPLED" for n in m.node_tree.nodes)]
if "lit" in WHAT or "lamps" in WHAT:
    for m in M: m.restore()
    w = bpy.data.worlds.new("SKY"); scene.world = w; w.use_nodes = True; nt = w.node_tree; b = next(n for n in nt.nodes if n.type == "BACKGROUND"); t = nt.nodes.new("ShaderNodeTexEnvironment"); t.image = bpy.data.images.load(os.path.join(REF, "sky.exr")); t.image.colorspace_settings.name = "Non-Color"; mp, tc = nt.nodes.new("ShaderNodeMapping"), nt.nodes.new("ShaderNodeTexCoord"); mp.inputs["Rotation"].default_value = (0, 0, math.radians(-90)); nt.links.new(tc.outputs["Generated"], mp.inputs[0]); nt.links.new(mp.outputs[0], t.inputs[0]); nt.links.new(t.outputs[0], b.inputs[0])
    g = bpy.data.materials.new("GROUND"); g.use_nodes = True; g.node_tree.nodes.clear(); a, d = g.node_tree.nodes.new("ShaderNodeOutputMaterial"), g.node_tree.nodes.new("ShaderNodeBsdfDiffuse"); d.inputs[0].default_value = (.12, .12, .12, 1); g.node_tree.links.new(d.outputs[0], a.inputs[0]); fl = build("GROUND", [(-150, -150, 0), (150, -150, 0), (150, 150, 0), (-150, 150, 0)], [(0, 1, 2), (0, 2, 3)], None, None, [g])
    cycles(max(int(o_["spp"]), 256), 12); scene.cycles.use_denoising = True; scene.cycles.denoiser = "OPENIMAGEDENOISE"
    for c in o_["cams"].split(","): camera(c, *CAMS[c]); shoot(os.path.join(REF, f"ref_{'lamps' if 'lamps' in WHAT else 'lit'}_{c}.exr"))
    bpy.data.objects.remove(fl); scene.cycles.use_denoising = False
if {"base", "nrm", "orm"} & set(WHAT):
    dark = flat_material("DARK"); next(n for n in dark.node_tree.nodes if n.type == "EMISSION").inputs[0].default_value = (0, 0, 0, 1)
    for o in inner: o.data.materials.clear(); o.data.materials.append(dark)
    w = bpy.data.worlds.new("BLACK"); scene.world = w; w.use_nodes = True; next(n for n in w.node_tree.nodes if n.type == "BACKGROUND").inputs[1].default_value = 0; cycles(int(o_["spp"]), 0)
    for what in ("base", "nrm", "orm"):
        if what not in WHAT: continue
        for m in M: view_channels(m, what)
        for c in o_["cams"].split(","): camera(c, *CAMS[c]); shoot(os.path.join(REF, f"ref_{what}_{c}.exr"))
