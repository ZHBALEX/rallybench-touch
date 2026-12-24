"""Reference pictures for the test page: the cockpit shot of the film with the water of the film's own solver, rendered in Cycles.
   blender -b --factory-startup --python pipeline/rain/ref_film.py -- frame=150 w=1920 h=1080 spp=128 [what=rain,dry,front,behind,pano,world]
Needs BUILD_DIR/rain/filmsim/rain_h_0150.png and rain_m_0150.png (rain_sim.py of the film with sim/motion.npz, t0 = 2.0369). Writes BUILD_DIR/rain/ref/<what>_0150.exr:
   rain   everything with wet glass and wiper, no motion blur        dry    the same without glass and wiper
   behind the outside of the car and the world without cabin, driver, glass and wiper: what the glass has behind it
   front  cabin, driver and wheel without the outside of the car: tells what stands in front of the glass
   pano   the outside alone from the middle of the glass, equirectangular in car space (middle = straight ahead, up = car Z)        world  the outside alone through the camera of the film"""
import os, sys, time
FILM, B = os.environ["FILM_DIR"], os.environ["BUILD_DIR"]; OUT = os.path.join(B, "rain", "ref"); sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(FILM, "assets"))
opt = dict(frame="150", w="1920", h="1080", spp="128", what="rain,dry,front,pano", mb="0"); opt.update(a.split("=", 1) for a in sys.argv[sys.argv.index("--") + 1:]); sys.argv = sys.argv[:sys.argv.index("--") + 1]; os.chdir(FILM)
import bpy, math, shot, rig
from mathutils import Matrix
os.makedirs(OUT, exist_ok=True); f, W, H, SPP = (int(opt[k]) for k in ("frame", "w", "h", "spp")); WHAT = opt["what"].split(",")
sh = shot.assemble("hero", dict(frames=str(f), chunk="1", parts="cabin,driver,wheel,car,rain")); S = bpy.context.scene; car = bpy.data.objects["CAR"]
for m in bpy.data.materials:                                                                      # still pictures instead of the sequence
    if m.node_tree:
        for n in m.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.label.startswith("RAIN_"):
                i = bpy.data.images.load(os.path.join(B, "rain", "filmsim", f"rain_{'m' if n.label.startswith('RAIN_M') else 'h'}_{f:04d}.png"), check_existing=True); i.source = "FILE"; i.colorspace_settings.name = "Non-Color"; n.image = i
coll = {c.name.split(".")[0]: c for c in bpy.data.collections["CARSET"].children}; print("PARTS", list(coll))


def render(name, spp=SPP, w=W, h=H):
    shot.quality(spp, w, h, dict(mb=opt["mb"])); S.frame_set(f); i = S.render.image_settings; i.file_format = "OPEN_EXR"; i.color_mode = "RGB"; i.color_depth = "16"; i.exr_codec = "ZIP"; S.render.filepath = os.path.join(OUT, f"{name}_{f:04d}.exr"); t = time.time(); bpy.ops.render.render(write_still=True); print("RENDERED", name, round(time.time() - t, 1), "s", flush=True)


def show(*names):
    for k, c in coll.items(): c.hide_render = not any(k.startswith(n) for n in names)


ALL = ("CABIN", "DRIVER", "WHEEL", "CAR", "RAIN", "VARG")
if "rain" in WHAT: show(*coll); render("rain")
if "dry" in WHAT: show(*[k for k in coll if not k.startswith("RAIN")]); render("dry")
if "front" in WHAT: show("CABIN", "DRIVER", "WHEEL"); render("front", 64)
if "behind" in WHAT: show("CAR", "VARG"); render("behind")
if "world" in WHAT: show(); render("world")
if "pano" in WHAT:
    show(); c = bpy.data.cameras.new("pano"); o = bpy.data.objects.new("pano", c); S.collection.objects.link(o); c.type = "PANO"
    try: c.panorama_type = "EQUIRECTANGULAR"
    except Exception: c.cycles.panorama_type = "EQUIRECTANGULAR"
    S.frame_set(f); o.matrix_world = car.matrix_world @ Matrix.Translation((0, .60, 1.20)) @ Matrix.Rotation(math.pi / 2, 4, "X"); S.camera = o; render("pano", 256, 2048, 1024)
