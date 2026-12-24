"""Reference pictures from Cycles for the proof page test/car_in.html: the film's own objects and materials (not the baked ones), rest pose, camera of the film, 2560 x 1440.
what: base, nrm, orm, emit (materials shown as light) · sky (film materials, the film's sky, no lamps) · clear (the same with plain transparent panes) · fill (only the four soft lamps, gain 1)
      white, whiteclear, whitefill (scene of the light bake, first hit white: even sky with the panes of the film, with clear panes, the four lamps: compare with view=prt, fill) · joined_base, joined_nrm, joined_orm (the joined meshes with their patched materials: must be equal to base, nrm, orm)
      lobes (the film's sky as a panorama -> mean colour of the 24 lobes, written to ref/lobes.json)
Writes BUILD_DIR/car_in/ref/<what>.exr. Usage: blender -b --python in_ref.py -- [what=base,nrm,orm] [spp=64] [w=2560] [steer=0]"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import json, in_joined as J, in_mats as X, in_light as L
from in_scene import *


def camera(w):
    sc = bpy.context.scene; c = hp.CAM_HERO; cd = bpy.data.cameras.new("hero"); o = bpy.data.objects.new("hero", cd); sc.collection.objects.link(o); loc, tgt = Vector(c["loc"]), Vector(c["target"]); o.location = loc; o.rotation_euler = rk.look_at(loc, tgt); cd.sensor_fit = "HORIZONTAL"; cd.angle = math.radians(c["hfov"]); cd.clip_start = .02; cd.dof.use_dof = False; sc.camera = o
    r = sc.render; r.resolution_x, r.resolution_y, r.resolution_percentage = w, w * 9 // 16, 100; r.image_settings.file_format = "OPEN_EXR"; r.image_settings.color_mode = "RGB"; r.image_settings.color_depth = "16"; r.image_settings.exr_codec = "DWAA"; r.film_transparent = False; return sc


def shoot(sc, name, spp, denoise=False):
    sc.cycles.samples = spp; sc.cycles.use_denoising = denoise; sc.render.filepath = f"{OUT}/ref/{name}.exr"; t = time.time(); bpy.ops.render.render(write_still=True); log(name, "%.1f s" % (time.time() - t))


def film(sc): c = sc.cycles; c.max_bounces = 9; c.diffuse_bounces = 3; c.glossy_bounces = 4; c.transmission_bounces = 9; c.transparent_max_bounces = 24; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = .6; c.sample_clamp_indirect = 5


def flat(sc): c = sc.cycles; c.max_bounces = 1; c.diffuse_bounces = c.glossy_bounces = c.transmission_bounces = 0; c.transparent_max_bounces = 24


def panes(show): 
    for o in bpy.data.objects:
        if o.type == "MESH" and any(s.material and s.material.name.startswith("CAR_GLASS") for s in o.material_slots): o.hide_render = not show; log("pane", o.name, "shown" if show else "hidden")


def main():
    a = args(); what = a.get("what", "base,nrm,orm").split(","); w = int(a.get("w", 2560)); spp = int(a.get("spp", 64)); os.makedirs(f"{OUT}/ref", exist_ok=True); black = lambda: L.sky(None)
    flats = [x for x in what if x in ("base", "nrm", "orm", "emit", "smooth", "extra")]; light = [x for x in what if x in ("sky", "clear", "fill")]; joined = [x for x in what if x.startswith("joined_")]
    if flats or light or "lobes" in what:
        S = load(); sc = J.gpu(); camera(w)
        if a.get("steer"): import driver_rig; driver_rig.apply_steering(float(a["steer"])); bpy.context.view_layer.update()
        if light:                                                                             # film materials first: the switches below change them
            film(sc); lamps = L.lamps()
            for x in [q for q in ("sky", "fill", "clear") if q in light]:
                if x == "clear":
                    for m in bpy.data.materials:
                        if m.name.startswith("CAR_GLASS"): out = next(n for n in m.node_tree.nodes if n.type == "OUTPUT_MATERIAL"); t = m.node_tree.nodes.new("ShaderNodeBsdfTransparent"); t.inputs[0].default_value = (.84, .90, .87, 1); m.node_tree.links.new(t.outputs[0], out.inputs["Surface"])
                [setattr(o, "hide_render", x != "fill") for o in lamps]
                if x == "fill": sc.world = black()
                else: import env_scene as E; sc.world = E.sky()
                shoot(sc, x, spp, True)
        if "lobes" in what:
            import env_scene as E
            sc.world = E.sky(); hide = [o for o in bpy.data.objects if not o.hide_render and o.type != "CAMERA"]; [setattr(o, "hide_render", True) for o in hide]; cd = bpy.data.cameras.new("pano"); cd.type = "PANO"; cd.panorama_type = "EQUIRECTANGULAR"; cam = bpy.data.objects.new("pano", cd); sc.collection.objects.link(cam); cam.matrix_world = Matrix.Rotation(math.pi / 2, 4, "X"); hero = sc.camera; sc.camera = cam; r = sc.render; keep = r.resolution_x, r.resolution_y; r.resolution_x, r.resolution_y = 1024, 512; shoot(sc, "world", 64)
            im = bpy.data.images.load(f"{OUT}/ref/world.exr"); im.colorspace_settings.name = "Non-Color"; q = np.empty(1024 * 512 * 4, "f4"); im.pixels.foreach_get(q); q = q.reshape(512, 1024, 4)[..., :3]; el = (np.arange(512) + .5) / 512 * np.pi - np.pi / 2; az = ((np.arange(1024) + .5) / 1024 - .5) * 2 * np.pi; e, z = np.meshgrid(el, az, indexing="ij"); d = np.stack([np.cos(e) * np.sin(z), np.cos(e) * np.cos(z), np.sin(e)], -1); B = L.lobes(d) * np.cos(e)[..., None]; c = np.einsum("hwl,hwc->lc", B, q) / B.sum((0, 1))[:, None]; json.dump(c.round(5).tolist(), open(f"{OUT}/ref/lobes.json", "w")); log("lobes", c.round(3).tolist())
            [setattr(o, "hide_render", False) for o in hide]; sc.camera = hero; r.resolution_x, r.resolution_y = keep
        if flats:
            flat(sc); sc.world = black(); panes(False); sw = {}
            for p, obs in S.items():
                for o in obs:
                    if visible(o):
                        for sl in o.material_slots:
                            if sl.material and sl.material.name not in sw: sw[sl.material.name] = X.prepare(sl.material)
            for x in flats: X.show(sw.values(), x); shoot(sc, x, min(spp, 64))
    if joined:
        S = load(); sc = J.gpu(); camera(w); R = J.replace(S, L.SETS_ALL); flat(sc); sc.world = black(); panes(False); sw = {}
        for o in S["car"]:
            if visible(o):
                for sl in o.material_slots:
                    if sl.material and sl.material.name not in sw: sw[sl.material.name] = X.prepare(sl.material)
        allsw = list(sw.values()) + [m for s in L.SETS_ALL for m in R[s][1]]
        for x in joined: X.show(allsw, x[7:]); shoot(sc, x, min(spp, 64))
    if {"white", "whitefill", "whiteclear"} & set(what):
        S, R, M, sc = L.setup(L.SETS_ALL); camera(w); lamps = L.lamps()
        for x in ("white", "whitefill", "whiteclear"):
            if x in what: sc.world = L.sky(None if x == "whitefill" else -1); L.panes({"white": "film", "whitefill": "lamps", "whiteclear": "clear"}[x]); [setattr(o, "hide_render", x != "whitefill") for o in lamps]; shoot(sc, x, spp, True)


if __name__ == "__main__": main()
