"""Reference for evening.py and the evening part of ambient.wgsl: the film's own world of the last shot as a panorama, and the mist over the land seen from above (Blender, processor is enough).
   ... --python pipeline/light/ref_evening.py -- [w=2048] [spp=16]     -> BUILD_DIR/light/ref_evening.npz: dir (h, w, 3), sky (with the disc), plain (as reflections see it), banks (n, n) with xy of its corners"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import stage_scene as T, bpy, numpy as np, evening as V
from stage_scene import E, log
import ext_b_air as air


def world(disc=True):
    """The film's functions build the evening; returns the lamp of the sun."""
    E.sky(); q = {k: v for k, v in V.SUN.items()}; so = E.sun(**q); s = V.SKY; air.evening(so, cover=s["cover"], scale=s["scale"], seed=s["seed"], gain=s["gain"], glow=s["glow"], dark=s["dark"], rim=s["rim"], hor=s["hor"], warm=s["warm"])
    if disc: d = V.DISC; air.disc(so, d["strength"], size=d["size"], glow=d["glow"], spread=d["spread"], veil=d["veil"], color=d["color"])
    return so


def picture(w, h, name):
    s = bpy.context.scene; r = s.render; r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100; r.image_settings.file_format = "OPEN_EXR"; r.image_settings.color_mode = "RGB"; r.image_settings.color_depth = "32"; r.filepath = os.path.join(T.OUT, name); bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(r.filepath + ("" if r.filepath.endswith(".exr") else ".exr")); im.colorspace_settings.name = "Non-Color"; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(h, w, 4)[::-1, :, :3].copy()


if __name__ == "__main__":
    o = T.options(); w, spp = int(o.get("w", 2048)), int(o.get("spp", 16)); T.rk.reset(); so = world(True); so.hide_render = True; T.cycles(spp); c = bpy.context.scene.cycles; c.pixel_filter_type = "BOX"; cd = bpy.data.cameras.new("PANO"); cd.type = "PANO"
    (cd if hasattr(cd, "panorama_type") else cd.cycles).panorama_type = "EQUIRECTANGULAR"; cam = bpy.data.objects.new("PANO", cd); bpy.context.scene.collection.objects.link(cam); cam.rotation_euler = (np.pi / 2, 0, 0); bpy.context.scene.camera = cam; out = {}
    nt = bpy.context.scene.world.node_tree; bg = nt.nodes["Background"]; out["sky"] = picture(w, w // 2, "ref_evening_sky.exr"); log("sky", out["sky"].mean((0, 1)), out["sky"].max((0, 1)))
    lp = [n for n in nt.nodes if n.type == "LIGHT_PATH"]
    for n in lp:                                                                                       # what every other ray sees
        for l in list(n.outputs["Is Camera Ray"].links): t = l.to_socket; nt.links.remove(l); t.default_value = 0
    out["plain"] = picture(w, w // 2, "ref_evening_plain.exr"); log("without disc", out["plain"].mean((0, 1)), out["plain"].max((0, 1)))
    k = nt.nodes.new("ShaderNodeVectorMath"); k.operation = "MULTIPLY_ADD"; k.inputs[1].default_value = k.inputs[2].default_value = (.5, .5, .5); tc = next(n for n in nt.nodes if n.type == "TEX_COORD"); nt.links.new(tc.outputs["Generated"], k.inputs[0]); [nt.links.remove(l) for l in list(bg.inputs[1].links)]; bg.inputs[1].default_value = 1; nt.links.new(k.outputs[0], bg.inputs[0]); out["dir"] = picture(w, w // 2, "ref_evening_dir.exr") * 2 - 1
    # the mist: a sheet that shines with the density of the banks, made with the same nodes as in the film
    n0, half, mid = 512, 300.0, np.array([-520.0, 760.0]); bpy.context.scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0; me = bpy.data.meshes.new("SHEET"); me.from_pydata([(mid[0] - half, mid[1] - half, 0), (mid[0] + half, mid[1] - half, 0), (mid[0] + half, mid[1] + half, 0), (mid[0] - half, mid[1] + half, 0)], [], [(0, 1, 2, 3)])
    m = bpy.data.materials.new("BANKS"); m.use_nodes = True; m.node_tree.nodes.clear(); N = air.Nodes(m.node_tree); M = V.MIST; q = N.xyz(N.new("NewGeometry").outputs["Position"]); f = N.smooth(N.noise(N.join(q[0], q[1], 0.0), 1 / M["patch"], 2.5, .5), .36, .66, M["clear"], 1.0); e = N.new("Emission"); m.node_tree.links.new(f, e.inputs[0]); mo = N.new("OutputMaterial"); m.node_tree.links.new(e.outputs[0], mo.inputs[0]); me.materials.append(m)
    ob = bpy.data.objects.new("SHEET", me); bpy.context.scene.collection.objects.link(ob); cd.type = "ORTHO"; cd.ortho_scale = 2 * half; cam.location = (*mid, 50); cam.rotation_euler = (0, 0, 0); out["banks"] = picture(n0, n0, "ref_evening_banks.exr")[..., 0]; out["banks_xy"] = np.array([mid - half, mid + half]); np.savez(f"{T.OUT}/ref_evening.npz", **{k: np.asarray(v, np.float32) for k, v in out.items()}); log("saved")
