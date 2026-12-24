"""Shared by all in_*.py scripts (inside of the car): puts cabin, driver, steering wheel and body together exactly as the film does, but standing still in the
rest pose: car space = world space, steering straight, head straight. Needs FILM_DIR (the film project) and BUILD_DIR (intermediate files)."""
import os, sys, math, time
sys.dont_write_bytecode = True
FILM = os.environ["FILM_DIR"].replace("\\", "/"); BUILD = os.environ["BUILD_DIR"].replace("\\", "/"); OUT = BUILD + "/car_in"; ASSETS = FILM + "/assets"
HERE = os.path.dirname(os.path.abspath(__file__)); [sys.path.insert(0, p) for p in (ASSETS, HERE, os.path.join(HERE, "..", "lib")) if p not in sys.path]
import bpy, numpy as np
from mathutils import Matrix, Vector
import rk, hardpoints as hp
os.makedirs(OUT, exist_ok=True); T0 = time.time()

HELPERS = ("Cam", "CabinBounce", "SideWindow", "Windscreen", "Dash")                          # test set of steering_wheel.blend, not part of the car


def log(*a): print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)
def args(): return dict(a.split("=", 1) if "=" in a else (a, "1") for a in (sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []))
def base(o): return (o if isinstance(o, str) else o.name).split(".")[0]


def wheel_frame(): t = hp.WHEEL_TILT; return Matrix(((1, 0, 0, hp.WHEEL_C[0]), (0, math.sin(t), -math.cos(t), hp.WHEEL_C[1]), (0, math.cos(t), math.sin(t), hp.WHEEL_C[2]), (0, 0, 0, 1)))


def append(blend):
    with bpy.data.libraries.load(f"{ASSETS}/{blend}", link=False) as (src, dst): dst.collections = [src.collections[0]]
    c = dst.collections[0]; bpy.context.scene.collection.children.link(c); return c


def load_wheel():
    """Steering wheel and display: display and column stand still, everything else turns with the rim."""
    C = bpy.data.collections.new("WHEEL"); bpy.context.scene.collection.children.link(C)
    with bpy.data.libraries.load(f"{ASSETS}/steering_wheel.blend", link=False) as (src, dst): dst.objects = [x for x in src.objects if x not in HELPERS]
    obs = [o for o in dst.objects if o]; [C.objects.link(o) for o in obs]; root = next(o for o in obs if o.name.startswith("SteeringWheel")); root.matrix_world = wheel_frame(); return C


def load(parts=("cabin", "driver", "wheel", "car"), fit=True):
    """Empty scene + the parts -> {part: [objects]}. Rest pose, hidden helpers removed. The car body moves a few cabin sheets under its skin, as in the film."""
    rk.reset(); out = {}
    for p in parts:
        out[p] = load_wheel() if p == "wheel" else append(p + ".blend"); log("loaded", p, len(out[p].all_objects), "objects")
    bpy.context.view_layer.update()
    if "car" in parts:
        import car_rig
        car_rig.pose(None) if fit else None                                                    # wheels straight, dampers at rest; calls fit_cabin()
    bpy.context.view_layer.update(); return {p: list(c.all_objects) for p, c in out.items()}           # lists: walking over collection.all_objects while data is created crashes Blender


def visible(o): return o.type in ("MESH", "CURVE", "FONT", "SURFACE") and not o.hide_render


def evaluated(o, dg):
    """Final mesh of an object (modifiers, text and curves applied) as a new data block; the caller removes it."""
    return bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
