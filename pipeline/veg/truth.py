"""Cycles pictures of the plants as the film's cockpit shot shows them, alone under the film's closed sky: the truth for size, colour and light of the levels.

    python pipeline/veg/truth.py views [name ...]                               cameras -> BUILD_DIR/veg/truth/views.json
    blender -b --python pipeline/veg/truth.py -- render [part=0/2] [name ...]   one EXR per camera
    python pipeline/veg/truth.py export [name ...]                              pictures for test/veg.html?proof=... -> shots/veg/truth
    python pipeline/veg/truth.py collect                                        BUILD_DIR/veg/truth/<name>.npz: per camera premultiplied colour, coverage, base colour, height
Cameras: "o" = the orthographic ones with which build.py measures, "p" = perspective, 1.24 m above the ground, at the distances where the levels change, every pixel as large as in the game (1920 wide, 66 degrees)."""
import glob, json, os, sys, time
import numpy as np
sys.dont_write_bytecode = True; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "../lib")]
DIR = os.path.join(os.environ["BUILD_DIR"], "veg", "truth"); SOIL = (.075, .065, .035); FOCAL = 960 / np.tan(np.radians(33))


def distances(kind, H): return [4, 6, 13, 28, 55] if H < 1.4 and kind not in ("sapling", "young_spruce") else [6, 14, 45] if H < 6 else [10, 20, 45]


def camera(H, R, d, side=.6, eye=1.24, limit=(1000, 800)):
    """Camera that shows a plant of the height H and radius R from the distance d in the size of the game."""
    w, h = (int(min(np.ceil(x / d * FOCAL / 4) * 4, l)) for x, l in ((2 * R * 1.15, limit[0]), (H * 1.15 + .06, limit[1]))); tz = min(H / 2, h / 2 / FOCAL * d * .94); return dict(kind="p", d=d, eye=[d * float(np.cos(side)), d * float(np.sin(side)), eye], target=[0, 0, float(tz)], w=max(w, 8), h=max(h, 8), hfov=float(2 * np.arctan(max(w, 8) / 2 / FOCAL)))


def views(names):
    import film as F, build as B
    f = os.path.join(DIR, "views.json"); V = json.load(open(f)) if os.path.exists(f) else {}
    for n in names:
        p = F.plant(n); T = B.triangles(p)[0]; q = B.Frame(p, T); V[n] = dict(px=q.px, box=list(q.box), bands=q.bands.tolist(), H=q.H, R=q.R, lod=F.shown(p), cams=[dict(kind="o", az=a, el=e) for a, e in q.views] + [camera(q.H, q.R, d) for d in distances(p.kind, q.H)])
    os.makedirs(DIR, exist_ok=True); json.dump(V, open(f, "w")); print(len(V), "plants", sum(len(v["cams"]) for v in V.values()), "cameras")


def render(names, part, spp):
    import bpy; from mathutils import Matrix, Vector; sys.path.insert(0, os.path.join(os.environ["FILM_DIR"], "assets")); argv = sys.argv; sys.argv = argv[:1]; import rk, env_scene as E, veg_lib, veg_mat, side_plan; sys.argv = argv
    S = rk.reset(); S["shot"] = "hero"; E.sky(); V = json.load(open(os.path.join(DIR, "views.json"))); names = [n for n in V if not names or n in names or n.rsplit("_", 1)[0] in names][part[0]::part[1]]
    with bpy.data.libraries.load(os.path.join(os.environ["FILM_DIR"], "assets", "veg.blend"), link=False) as (src, dst): dst.objects = [f"{n}_{V[n]['lod']}" for n in names if f"{n}_{V[n]['lod']}" in src.objects]
    O = {o.name.split(".")[0].rsplit("_", 1)[0]: o for o in dst.objects if o}
    for m in {m for o in O.values() for m in o.data.materials}: veg_lib.lighten(m, side_plan.LIFT["hero"])
    for o in O.values(): S.collection.objects.link(o); o.location = (0, 0, 0); o.rotation_euler = (0, 0, 0); o.scale = (1, 1, 1); o.hide_render = True
    veg_mat.freeze_random(); me = bpy.data.meshes.new("GROUND"); me.from_pydata([(-300, -300, 0), (300, -300, 0), (300, 300, 0), (-300, 300, 0)], [], [(0, 1, 2, 3)]); g = bpy.data.objects.new("GROUND", me); S.collection.objects.link(g); m = bpy.data.materials.new("SOIL"); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*SOIL, 1); b.inputs["Roughness"].default_value = 1; me.materials.append(m); g.visible_camera = False
    cd = bpy.data.cameras.new("C"); cam = bpy.data.objects.new("C", cd); S.collection.objects.link(cam); S.camera = cam; cd.sensor_fit = "HORIZONTAL"; cd.clip_end = 900; cd.clip_start = .05
    r = S.render; rk.gpu(S); c = S.cycles; c.use_adaptive_sampling = False; c.use_denoising = False; c.pixel_filter_type = "BOX"; c.max_bounces = 10; c.diffuse_bounces = 6; c.glossy_bounces = 4; c.transmission_bounces = 8; c.sample_clamp_indirect = 0; r.film_transparent = True; r.use_persistent_data = True; r.resolution_percentage = 100; L = S.view_layers[0]; L.use_pass_position = L.use_pass_diffuse_color = L.use_pass_glossy_direct = L.use_pass_glossy_indirect = L.use_pass_glossy_color = True; i = r.image_settings
    if hasattr(i, "media_type"): i.media_type = "MULTI_LAYER_IMAGE"
    i.file_format = "OPEN_EXR_MULTILAYER"; i.color_depth = "16"; i.exr_codec = "ZIP"
    for n in names:
        if n not in O: print("MISSING", n); continue
        q, t0 = V[n], time.time(); O[n].hide_render = False; hw, z0, z1 = q["box"]; zc = (z0 + z1) / 2
        for k, a in enumerate(q["cams"]):
            if a["kind"] == "o": ce, se = np.cos(a["el"]), np.sin(a["el"]); f = Vector((np.cos(a["az"]) * ce, np.sin(a["az"]) * ce, se)); hh = (z1 - z0) / 2 * ce + hw * se; w, h = int(np.ceil(2 * hw / q["px"])), int(np.ceil(2 * hh / q["px"])); cd.type = "ORTHO"; cd.ortho_scale = w * q["px"]; at = Vector((0, 0, zc)) + f * 120; c.samples = max(24, spp // 4)
            else: at = Vector(a["eye"]); f = (at - Vector(a["target"])).normalized(); w, h = a["w"], a["h"]; cd.type = "PERSP"; cd.angle_x = a["hfov"]; c.samples = int(np.clip(spp * 60000 / (w * h), spp / 2, spp * 12))
            x = Vector((0, 0, 1)).cross(f).normalized(); u = f.cross(x); M = Matrix((x, u, f)).transposed().to_4x4(); M.translation = at; cam.matrix_world = M; r.resolution_x, r.resolution_y = w, h; r.filepath = os.path.join(DIR, f"{n}~{k}.exr"); bpy.ops.render.render(write_still=True)
        O[n].hide_render = True; print("TRUTH", n, len(q["cams"]), "cameras", round(time.time() - t0, 1), "s", flush=True)


def passes(path):
    import OpenEXR
    c = {k: v.pixels for q in OpenEXR.File(path, separate_channels=True).parts for k, v in q.channels.items()}
    def g(names, a):
        for t in names:
            q = [next((v for k, v in c.items() if k.endswith(f"{t}.{x}")), None) for x in a]
            if all(v is not None for v in q): return np.stack(q, -1).astype(np.float32)
        raise KeyError((names, list(c)))
    gl = g(("Glossy Color", "GlossCol"), "RGB") * (g(("Glossy Direct", "GlossDir"), "RGB") + g(("Glossy Indirect", "GlossInd"), "RGB")); return g(("Combined",), "RGBA"), g(("Position",), "XYZ"), g(("Diffuse Color", "DiffCol"), "RGB"), gl


def collect():
    V = json.load(open(os.path.join(DIR, "views.json")))
    for n, q in V.items():
        fs = [os.path.join(DIR, f"{n}~{k}.exr") for k in range(len(q["cams"]))]
        if not all(os.path.exists(f) for f in fs): continue
        out = {}
        for k, f in enumerate(fs): C, P, D, G = passes(f); out.update({f"c{k}": C.astype(np.float16), f"d{k}": D.astype(np.float16), f"g{k}": G.astype(np.float16), f"z{k}": P[..., 2].astype(np.float16)})
        np.savez_compressed(os.path.join(DIR, n + ".npz"), **out); [os.remove(f) for f in fs]; a = sum(out[f"c{k}"][..., 3].astype(float).sum() for k in range(len(fs))); m = lambda x: (sum(out[f"{x}{k}"][..., :3].astype(float).sum((0, 1)) for k in range(len(fs))) / a).round(4); print(f"{n:16s} picture {m('c')} base colour {m('d')} gloss {m('g')}", flush=True)


def export(names):
    """The perspective pictures for the viewer (test/veg.html?proof=...): half floats, premultiplied, one file per plant, and a list of the cameras."""
    to = os.path.join(HERE, "../../shots/veg/truth"); os.makedirs(to, exist_ok=True); V = json.load(open(os.path.join(DIR, "views.json"))); f = os.path.join(to, "index.json"); I = json.load(open(f)) if os.path.exists(f) else {}
    for n in names:
        z = np.load(os.path.join(DIR, n + ".npz")); at, out, I[n] = 0, [], []
        for k, c in enumerate(V[n]["cams"]):
            if c["kind"] == "p": a = z[f"c{k}"]; out.append(a.astype("<f2").tobytes()); I[n].append(dict(c, at=at)); at += a.size
        open(os.path.join(to, n + ".bin"), "wb").write(b"".join(out))
    json.dump(I, open(f, "w")); print(len(I), "plants")


if __name__ == "__main__":
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]; what = a[0]; o = dict(x.split("=") for x in a[1:] if "=" in x); names = [n for x in a[1:] if "=" not in x for n in x.split(",")]
    if what == "views":
        import film as F
        views([n for n in F.NAMES if not names or n in names or F.kind(n) in names])
    if what == "render": render(names, [int(v) for v in o.get("part", "0/1").split("/")], int(o.get("spp", 128)))
    if what == "collect": collect()
    if what == "export": export(names or [n for n in json.load(open(os.path.join(DIR, "views.json"))) if n.endswith("_a")])
