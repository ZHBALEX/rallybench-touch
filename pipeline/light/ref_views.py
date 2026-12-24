"""Reference pictures for the test page, rendered in the film's own scene (Blender, needs the graphics card).
   blender -b --factory-startup --python pipeline/light/ref_views.py -- frames=30,150 w=960 h=540 spp=64
Writes BUILD_DIR/light/ref/: sky.exr (the film's world alone, equirectangular, no sun), sky_sun.exr (sun fully out) and for every frame of the cockpit shot, without the car:
   a_0030.exr multilayer: Combined with fog, Position;   b_0030.exr the same picture without the fog between the lens and the first surface (reflections keep theirs).
Option cpu=1: without the graphics card. Option parts=1 writes instead p_0030.exr: every pixel is one point of one surface (no smoothing of edges, no fog, sharp lens), with material, object, place, normal, base colour, light on it and gloss, and names.json for
the numbers of materials and objects: with it the light and the colours of the game can be compared plant by plant (plants_check.py)."""
import json, os, sys, time
FILM, OUT = os.environ["FILM_DIR"], os.path.join(os.environ["BUILD_DIR"], "light", "ref"); sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(FILM, "assets"))
opt = dict(a.split("=", 1) for a in sys.argv[sys.argv.index("--") + 1:]); sys.argv = sys.argv[:sys.argv.index("--") + 1]; os.chdir(FILM)
import bpy, math, rk, env_scene as E, shot
os.makedirs(OUT, exist_ok=True)


def render(path, passes=False):
    s = bpy.context.scene; i = s.render.image_settings; v = s.view_layers[0]; v.use_pass_position = passes
    if hasattr(i, "media_type"): i.media_type = "MULTI_LAYER_IMAGE" if passes else "IMAGE"
    i.file_format = "OPEN_EXR_MULTILAYER" if passes else "OPEN_EXR"; i.color_depth = "32"; i.exr_codec = "ZIP"; s.render.filepath = path; t = time.time(); bpy.ops.render.render(write_still=True); print("RENDERED", path, round(time.time() - t, 1), "s", flush=True)


def sky():
    S = rk.reset(); E.sky(); rk.gpu(S); c = bpy.data.cameras.new("c"); o = bpy.data.objects.new("c", c); S.collection.objects.link(o); S.camera = o; c.type = "PANO"
    try: c.panorama_type = "EQUIRECTANGULAR"
    except Exception: c.cycles.panorama_type = "EQUIRECTANGULAR"
    o.rotation_euler = (math.pi / 2, 0, 0); S.render.resolution_x, S.render.resolution_y = 1024, 512; S.cycles.samples = 16; S.cycles.use_denoising = False; S.cycles.pixel_filter_type = "BOX"; S.view_settings.view_transform = "Raw"; render(f"{OUT}/sky.exr")
    q = shot.SHOTS["hero"]["sun"]; E.sun(**q); render(f"{OUT}/sky_sun.exr")


def views(fr, w, h, spp):
    sh = shot.assemble("hero", dict(frames=",".join(map(str, fr)), chunk="1", parts="none", rain="0")); shot.quality(spp, w, h, dict(mb="0", dn="0", noise="0")); S = bpy.context.scene; S.cycles.use_adaptive_sampling = False; S.cycles.seed = 7
    if "cpu" in opt: S.cycles.device = "CPU"
    if opt.get("parts", "0") == "0":
        for f in fr: S.frame_set(f); render(f"{OUT}/a_{f:04d}.exr", True)
    g = E.atmos_group(); mx = next(n for n in g.nodes if n.type == "MIX_SHADER"); src = mx.inputs[0].links[0].from_socket; lp = g.nodes.new("ShaderNodeLightPath"); m = g.nodes.new("ShaderNodeMath"); m.operation = "SUBTRACT"; m.inputs[0].default_value = 1; g.links.new(lp.outputs["Is Camera Ray"], m.inputs[1])
    k = g.nodes.new("ShaderNodeMath"); k.operation = "MULTIPLY"; g.links.new(src, k.inputs[0]); g.links.new(m.outputs[0], k.inputs[1]); g.links.new(k.outputs[0], mx.inputs[0])
    if opt.get("parts", "0") != "0": surfaces(fr, S)
    else:
        for f in fr: S.frame_set(f); render(f"{OUT}/b_{f:04d}.exr", True)


def surfaces(fr, S):
    """One point per pixel with everything that is known about it."""
    c, v = S.cycles, S.view_layers[0]; c.pixel_filter_type = "BOX"; c.filter_width = .01; S.camera.data.dof.use_dof = False; names = {}
    for k, l in (("materials", bpy.data.materials), ("objects", bpy.data.objects)):
        names[k] = [x.name for x in l]
        for i, x in enumerate(l): x.pass_index = i + 1
    json.dump(names, open(f"{OUT}/names.json", "w")); v.use_pass_normal = v.use_pass_material_index = v.use_pass_object_index = v.use_pass_diffuse_direct = v.use_pass_diffuse_indirect = v.use_pass_diffuse_color = v.use_pass_glossy_direct = v.use_pass_glossy_indirect = v.use_pass_glossy_color = True
    for f in fr: S.frame_set(f); render(f"{OUT}/p_{f:04d}.exr", True)


if opt.get("sky", "1") != "0": sky()
if opt.get("frames"): views([int(x) for x in opt["frames"].split(",")], int(opt.get("w", 960)), int(opt.get("h", 540)), int(opt.get("spp", 64)))
