"""What the car sees around itself in the film: 360 degree picture from the middle of the cabin without the car, and its mean colours in the 24 lobes of docs/ARCHITECTURE.md (car space), to compare with the lobes of the game.
Writes BUILD_DIR/car_in/film/around_<frame>.exr and lobes_<frame>.json {lobes: [[r, g, b] x 24]}.
Usage: blender -b --python in_around.py -- [frames=150,528] [w=512] [spp=128]"""
import os, sys, json, math
sys.dont_write_bytecode = True; FILM = os.environ["FILM_DIR"].replace("\\", "/"); OUT = os.environ["BUILD_DIR"].replace("\\", "/") + "/car_in/film"; os.makedirs(OUT, exist_ok=True); os.chdir(FILM); sys.path[:0] = [FILM + "/assets"]
import bpy, numpy as np, shot, rig

EL = (-25, 8, 45)


def lobes(d):
    az = np.arctan2(d[..., 0], d[..., 1]); el = np.degrees(np.arcsin(np.clip(d[..., 2], -1, 1))); lo = np.cos(np.pi / 2 * np.clip((el + 25) / 33, 0, 1)) ** 2; hi = np.sin(np.pi / 2 * np.clip((el - 8) / 37, 0, 1)) ** 2; band = np.stack([lo, 1 - lo - hi, hi], -1); w = []
    for b in range(3):
        for j in range(8): t = (az / (2 * np.pi) - j / 8 + .5) % 1 - .5; w.append(np.cos(np.pi / 2 * np.minimum(np.abs(t) * 8, 1)) ** 2 * band[..., b])
    return np.stack(w, -1)


a = dict(x.split("=", 1) for x in sys.argv[sys.argv.index("--") + 1:]); w = int(a.get("w", 512))
for f in [int(x) for x in a.get("frames", "150").split(",")]:
    shot.assemble("hero", dict(frames=str(f), parts="none", fill="0", chunk="1")); shot.quality(int(a.get("spp", 128)), w, w // 2, dict(noise=".004")); s = bpy.context.scene; s.render.use_motion_blur = False; car = next(o for o in bpy.data.objects if o.name.startswith("CAR") and o.type == "EMPTY" and o.parent is None); print("car:", car.name)
    cd = bpy.data.cameras.new("around"); cd.type = "PANO"
    try: cd.panorama_type = "EQUIRECTANGULAR"
    except Exception: cd.cycles.panorama_type = "EQUIRECTANGULAR"
    o = bpy.data.objects.new("around", cd); s.collection.objects.link(o); o.parent = car; o.location = (0, .25, 1.05); o.rotation_euler = (math.pi / 2, 0, 0); s.camera = o; i = s.render.image_settings
    try: i.media_type = "IMAGE"
    except Exception: pass
    i.file_format = "OPEN_EXR"; i.color_depth = "32"; s.frame_set(f); s.render.filepath = f"{OUT}/around_{f:04d}.exr"; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(s.render.filepath); p = np.empty(w * (w // 2) * 4, "f4"); im.pixels.foreach_get(p); p = p.reshape(w // 2, w, 4)[..., :3]
    v, u = np.meshgrid((np.arange(w // 2) + .5) / (w // 2), (np.arange(w) + .5) / w, indexing="ij"); el = (v - .5) * np.pi; az = (u - .5) * 2 * np.pi; d = np.stack([np.sin(az) * np.cos(el), np.cos(az) * np.cos(el), np.sin(el)], -1); W = lobes(d) * np.cos(el)[..., None]; L = np.einsum("ijk,ijc->kc", W, p) / W.sum((0, 1))[:, None]
    json.dump(dict(lobes=np.round(L, 5).tolist(), order="azimuth 45 deg x j from forward to the right, then the bands -25, 8, 45 deg"), open(f"{OUT}/lobes_{f:04d}.json", "w")); shot.log("frame", f, "lobes (brightness)", np.round(L @ (.2126, .7152, .0722), 3).reshape(3, 8).tolist())
