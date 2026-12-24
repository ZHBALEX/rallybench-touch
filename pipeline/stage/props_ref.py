"""Reference pictures of the things beside the road from Cycles: road, land and props of the film without plants and fog under the film's sky; the same cameras as test/stage_props.html. Runs inside Blender (needs the film project).
   blender -b --factory-startup --python pipeline/stage/props_ref.py -- view=post:122.5:2.6:.7:20:-8:40,pole:...  [spp=256] [w=1280 h=720] [sun=0|1] [out=BUILD_DIR/stage/ref] [plants=1] [dev=cpu]
A view is name:s:d:height above the ground:yaw:pitch:horizontal angle. Writes <out>/<name>.exr (linear, film units). plants=1: the whole scene with plants, litter and fog, to look for things that the game does not have (game: stage_props.html with open=0)."""
import sys, os, math, time
sys.dont_write_bytecode = True; FILM = os.environ["FILM_DIR"]; BUILD = os.environ.get("BUILD_DIR", "build"); sys.path.insert(0, os.path.join(FILM, "assets"))
opt = dict(a.split("=", 1) for a in sys.argv[sys.argv.index("--") + 1:]); sys.argv = sys.argv[:1]
import bpy, numpy as np, rk, route as R, env_scene as E, ext_b, shot, road_mat, ground_mat, diet, props               # noqa: E402,F401
PLANTS = opt.get("plants", "0") != "0"
for m in () if PLANTS else (E, road_mat, ground_mat, props): m.fogged = lambda x: x                                      # no fog
road_mat.focus = lambda s0, s1: (s0, s1); C = np.load(os.path.join(FILM, "sim", "cam_hero.npz")); T0 = time.time(); out = opt.get("out", f"{BUILD}/stage/ref"); os.makedirs(out, exist_ok=True)


def scene(s0, s1):
    S = rk.reset(); S.render.fps = 30; S.frame_start, S.frame_end = 1, 560; S["shot"] = "hero"; S["t0"] = float(C["t0"]); E.sky(); h = shot.SHOTS["hero"]
    if opt.get("sun", "0") != "0": E.sun_keys(E.sun(**h["sun"]), h["sun_keys"])
    col = rk.collection("ENV"); s0, s1 = max(0, s0) // 10.2 * 10.2, min(R.L, -(-s1 // 10.2) * 10.2); road_mat.build_road(s0, s1, col=col, litter=PLANTS); ground_mat.build_terrain(s0, s1, col=col); props.build(s0, s1, col)
    if PLANTS: import veg_lib; E.build_scatter(s0, s1, veg_lib.load(), col=col, reach=70, coarse=1)
    return S


for q in opt["view"].split(","):
    n, *x = q.split(":"); s, d, h, yaw, pitch, fov = (float(v) for v in x); S = scene(s - 14, s + float(opt.get("ahead", 120))); S.frame_set(int(opt.get("frame", 150))); c = R.centre(s); r, a = R.right(s), R.ahead(s)
    p = np.array([c[0] + r[0] * d, c[1] + r[1] * d, c[2] + float(R.surface(np.array([s]), np.array([d]))["z"][0]) + h]); y = math.radians(yaw); w = np.array([a[0] * math.cos(y) + r[0] * math.sin(y), a[1] * math.cos(y) + r[1] * math.sin(y), math.tan(math.radians(pitch))]); rk.camera("c", tuple(p), tuple(p + w), hfov=fov)
    if opt.get("dev") == "cpu": S.render.engine = "CYCLES"; S.cycles.device = "CPU"
    else: rk.gpu(S)
    k, g = S.cycles, S.render; g.resolution_x, g.resolution_y, g.resolution_percentage = int(opt.get("w", 1280)), int(opt.get("h", 720)), 100; k.samples = int(opt.get("spp", 256)); k.use_adaptive_sampling = False; k.use_denoising = PLANTS; k.max_bounces = 6; k.diffuse_bounces = 3; k.glossy_bounces = 3; k.sample_clamp_indirect = 5.0
    S.world.cycles.sampling_method = "MANUAL"; S.world.cycles.sample_map_resolution = 1024; i = g.image_settings; i.file_format = "OPEN_EXR"; i.color_mode = "RGB"; i.color_depth = "16"; i.exr_codec = "ZIP"; g.filepath = f"{out}/{n}.exr"; t = time.time(); bpy.ops.render.render(write_still=True); print(f"{n} {time.time() - t:.1f} s, camera {p.round(3).tolist()}, total {time.time() - T0:.1f} s", flush=True)
