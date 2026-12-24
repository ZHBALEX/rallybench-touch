"""Reference pictures of road and ground from Cycles: the film's scene without plants, trees, props, litter and fog under the film's sky, camera of the cockpit shot. Runs inside Blender (needs the film project).
   blender -b --factory-startup --python pipeline/road/reference.py -- frames=30,150 [spp=512] [w=1920 h=1080] [sun=0|1] [out=BUILD_DIR/road/ref] [view=s:d:h:yaw:pitch:hfov,...] [parts=road,land] [passes=1]
Writes <out>_<frame>.exr (linear, film units) and with passes=1 <out>_<frame>_albedo.exr, _normal.exr."""
import sys, os, math, time, glob
sys.dont_write_bytecode = True; FILM = os.environ["FILM_DIR"]; BUILD = os.environ.get("BUILD_DIR", "build"); sys.path.insert(0, os.path.join(FILM, "assets"))
opt = dict(a.split("=", 1) for a in sys.argv[sys.argv.index("--") + 1:]); sys.argv = sys.argv[:1]
import bpy, numpy as np, rk, route as R, hardpoints as hp, env_scene as E, ext_b, shot, road_mat, ground_mat, diet      # noqa: E402,F401  (ext_b adds five pools to the route)
from mathutils import Matrix                                                                                            # noqa: E402
for m in (E, road_mat, ground_mat): m.fogged = lambda x: x                                                              # no fog
road_mat.focus = lambda s0, s1: (s0, s1)                                                                                # the mesh of long stretches, as in the cockpit shot
C = np.load(os.path.join(FILM, "sim", "cam_hero.npz")); RUN = np.load(os.path.join(FILM, "sim", "run.npz")); T0 = time.time()


def scene(s0, s1):
    S = rk.reset(); S.render.fps = 30; S.frame_start, S.frame_end = 1, 560; S["shot"] = "hero"; S["t0"] = float(C["t0"]); E.sky(); h = shot.SHOTS["hero"]
    if opt.get("sun", "1") != "0": E.sun_keys(E.sun(**h["sun"]), h["sun_keys"])
    col = rk.collection("ENV"); s0, s1 = max(0, s0) // 10.2 * 10.2, min(R.L, -(-s1 // 10.2) * 10.2); p = opt.get("parts", "road,land")
    if "road" in p: road_mat.build_road(s0, s1, col=col, litter=False)
    if "land" in p: ground_mat.build_terrain(s0, s1, col=col)
    diet.diet("hero", True); return S


def picture(S, name):
    rk.gpu(S); c, r = S.cycles, S.render; r.resolution_x, r.resolution_y, r.resolution_percentage = int(opt.get("w", 1920)), int(opt.get("h", 1080)), 100; c.samples = int(opt.get("spp", 512)); c.use_adaptive_sampling = False; c.use_denoising = False; c.max_bounces = 6; c.diffuse_bounces = 3; c.glossy_bounces = 3; c.sample_clamp_indirect = 5.0; c.blur_glossy = .6; c.caustics_reflective = c.caustics_refractive = False
    for m in bpy.data.materials: m.cycles.emission_sampling = "NONE"
    S.world.cycles.sampling_method = "MANUAL"; S.world.cycles.sample_map_resolution = 1024; v = S.view_layers[0]; v.use_pass_diffuse_color = v.use_pass_normal = v.use_pass_glossy_color = opt.get("passes", "1") != "0"
    i = r.image_settings; i.file_format = "OPEN_EXR"; i.color_mode = "RGB"; i.color_depth = "16"; i.exr_codec = "ZIP"; t = time.time(); out = opt.get("out", f"{BUILD}/road/ref") + "_" + name; os.makedirs(os.path.dirname(out), exist_ok=True)
    if opt.get("passes", "1") != "0":
        g = bpy.data.node_groups.new("OUT", "CompositorNodeTree"); S.compositing_node_group = g; rl = g.nodes.new("CompositorNodeRLayers")
        for pas, nm in (("Image", ""), ("Diffuse Color", "_albedo"), ("Normal", "_normal")):
            f = g.nodes.new("CompositorNodeOutputFile"); f.directory = os.path.dirname(out); f.file_name = os.path.basename(out) + nm; f.format.media_type = "IMAGE"; f.format.file_format = "OPEN_EXR"; f.format.color_mode = "RGB"; f.format.color_depth = "16"; f.format.exr_codec = "ZIP"; f.file_output_items.new("RGBA", "x"); g.links.new(rl.outputs[pas], f.inputs[0])
        old = set(glob.glob(os.path.dirname(out) + "/**/*.exr", recursive=True)); old = {q: os.path.getmtime(q) for q in old}; bpy.ops.render.render(write_still=False)
        for q in sorted(glob.glob(os.path.dirname(out) + "/**/*.exr", recursive=True)):                                    # Blender adds a frame number, take it away
            if old.get(q) != os.path.getmtime(q): nm = "_albedo" if "_albedo" in q else "_normal" if "_normal" in q else ""; os.replace(q, out + nm + ".exr"); print("  ", os.path.basename(q), "->", os.path.basename(out + nm + ".exr"))
    else: r.filepath = out + ".exr"; bpy.ops.render.render(write_still=True)
    print(f"{name} {time.time() - t:.1f} s, total {time.time() - T0:.1f} s", flush=True)


for f in [int(x) for x in opt.get("frames", "").split(",") if x]:
    s = float(np.interp(float(C["t0"]) + (f - 1) / 30, RUN["t"], RUN["s"])); S = scene(s - 12, s + float(opt.get("ahead", 260))); S.frame_set(f); cam = rk.camera("c", (0, 0, 0), (0, 1, 0), hfov=hp.CAM_HERO["hfov"]); cam.matrix_world = Matrix(C["cam"][f - 1].tolist()); picture(S, f"{f:04d}")
for k, q in enumerate(x for x in opt.get("view", "").split(",") if x):
    s, d, h, yaw, pitch, fov = (float(x) for x in q.split(":")); S = scene(s - 14, s + 200); S.frame_set(int(opt.get("frame", 40))); c = R.centre(s); r, a = R.right(s), R.ahead(s); z = c[2] + float(R.surface(np.array([s]), np.array([d]))["z"][0]) + h; p = np.array([c[0] + r[0] * d, c[1] + r[1] * d, z]); y = math.radians(yaw); w = np.array([a[0] * math.cos(y) + r[0] * math.sin(y), a[1] * math.cos(y) + r[1] * math.sin(y), math.tan(math.radians(pitch))])
    cam = rk.camera("c", tuple(p), tuple(p + w), hfov=fov); bpy.context.view_layer.update(); m = cam.matrix_world; print(f"cam v{k} " + ":".join(f"{x:.6f}" for x in [m[i][j] for j in range(4) for i in range(3)] + [fov]), flush=True); picture(S, f"v{k}")
