"""car/pano.pack: the cabin seen from its middle, for reflections inside (driver and steering wheel removed). See docs/ASSETS.md.
lobes = light on the first surface in every direction (irradiance / pi of a white surface, all bounces with the grey baked materials), one picture per lobe of the sky · tint = base colour of that surface · mask = open window.
So the picture for reflections is  sum(L_i * lobes_i * scale_i) * tint  where mask = 0, and the world outside where mask = 255. Behind the windows the pictures are filled with the colours of the frame, so that nothing dark bleeds in.
Usage: blender -b --python in_pano.py -- [spp=2048]     Writes BUILD_DIR/car_in/pano.npz; then: python in_pano.py pack   (outside Blender) writes public/assets/car/pano.pack"""
import os, sys; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
POS = (0.0, .25, 1.05); W, H = 256, 128


def render():
    import bpy, in_light as L
    from in_scene import args, log, OUT, Matrix
    a = args(); S, R, M, sc = L.setup(L.SETS_ALL); [R[s][0].__setattr__("hide_render", True) for s in ("driver", "wheel")]
    cd = bpy.data.cameras.new("pano"); cd.type = "PANO"; cd.panorama_type = "EQUIRECTANGULAR"; cam = bpy.data.objects.new("pano", cd); sc.collection.objects.link(cam); cam.matrix_world = Matrix.Translation(POS) @ Matrix.Rotation(np.pi / 2, 4, "X"); cd.clip_start = .001; sc.camera = cam             # looks along +Y, up = +Z; column 0 = straight back
    r = sc.render; r.resolution_x, r.resolution_y, r.resolution_percentage = W, H, 100; r.film_transparent = True; r.image_settings.file_format = "OPEN_EXR"; r.image_settings.color_mode = "RGBA"; r.image_settings.color_depth = "32"; sc.cycles.samples = int(a.get("spp", 2048)); sc.cycles.use_denoising = False; sc.cycles.max_bounces = 9; sc.cycles.film_transparent_glass = True; sc.cycles.film_transparent_roughness = .1; sc.view_settings.view_transform = "Raw"; out = {}
    def shoot(nm):
        p = f"{OUT}/pano_{nm}.exr"; r.filepath = p; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(p); q = np.empty(W * H * 4, "f4"); im.colorspace_settings.name = "Non-Color"; im.pixels.foreach_get(q); bpy.data.images.remove(im); os.remove(p); return q.reshape(H, W, 4)[::-1]
    for k in range(8): sc.world = L.sky(k); q = shoot(f"l{k}"); out[f"l{k}"] = q; log("pano", k, q[..., :3].mean((0, 1)), "open", float((1 - q[..., 3]).mean()))
    # base colour: the baked picture as emission, no light
    sc.world = L.sky(None); b = np.load(f"{OUT}/bk_cabin_base.npy"); n = b.shape[0]; im = bpy.data.images.new("pano_base", n, n, is_data=False); im.pixels.foreach_set(np.concatenate([b / 255.0, np.ones((n, n, 1))], -1).astype("f4")[::-1].ravel()); im.update(); im.pack(); m = M["cabin"][0]; nt = m.node_tree; o = next(x for x in nt.nodes if x.type == "OUTPUT_MATERIAL"); e = nt.nodes.new("ShaderNodeEmission"); t = nt.nodes.new("ShaderNodeTexImage"); t.image = im; u = nt.nodes.new("ShaderNodeUVMap"); u.uv_map = "atlas"; nt.links.new(u.outputs[0], t.inputs["Vector"]); nt.links.new(t.outputs["Color"], e.inputs["Color"]); nt.links.new(e.outputs[0], o.inputs["Surface"])
    for x in S["car"]:
        for sl in x.material_slots:
            m = sl.material
            if not m or m.name.startswith("CAR_GLASS") or m.get("pano"): continue
            m["pano"] = 1; nt = m.node_tree; p = next((q for q in nt.nodes if q.type == "BSDF_PRINCIPLED"), None); o = next((q for q in nt.nodes if q.type == "OUTPUT_MATERIAL"), None)
            if p and o: e = nt.nodes.new("ShaderNodeEmission"); i = p.inputs["Base Color"]; e.inputs["Color"].default_value = i.default_value; [nt.links.new(l.from_socket, e.inputs["Color"]) for l in list(i.links)]; nt.links.new(e.outputs[0], o.inputs["Surface"])
    sc.cycles.samples = 256; out["tint"] = shoot("tint"); np.savez(f"{OUT}/pano.npz", **out); log("pano done")


def pack():
    sys.path.insert(0, os.path.join(HERE, "..", "lib")); import pack as PK
    from scipy import ndimage as nd
    B = os.environ["BUILD_DIR"]; z = np.load(f"{B}/car_in/pano.npz"); A = np.concatenate([z[f"l{k}"][..., :3] for k in range(8)], -1).astype("f8"); a = z["l0"][..., 3].astype("f8"); tint = z["tint"][..., :3] / np.maximum(z["tint"][..., 3:], 1e-3); ok = a > .5; A = A / np.maximum(a, 1e-3)[..., None]
    def fill(x):
        t = np.concatenate([x, x, x], 1); m = np.concatenate([ok] * 3, 1); i = nd.distance_transform_edt(~m, return_indices=True)[1]; return t[i[0], i[1]][:, W:2 * W]
    A, tint = fill(A), fill(tint); sc = np.maximum(np.quantile(A.reshape(-1, 24), .9995, axis=0), 1e-6); srgb = np.where(tint < .0031308, tint * 12.92, 1.055 * np.maximum(tint, 1e-9) ** (1 / 2.4) - .055)
    ar = dict(lobes=np.round(np.sqrt(np.clip(A / sc, 0, 1)) * 255).astype("u1").transpose(2, 0, 1), mask=np.round(np.clip(1 - a, 0, 1) * 255).astype("u1"), tint=np.round(np.clip(srgb, 0, 1) * 255).astype("u1")); ar = {k: np.ascontiguousarray(v) for k, v in ar.items()}
    pub = os.path.normpath(os.path.join(HERE, "..", "..", "public", "assets", "car")); meta = dict(pos=list(POS), scale=[round(float(x), 7) for x in sc], note="lobes: light on the first surface (irradiance / pi, white), tint: its base colour (sRGB); picture = sum(L_i * lobe_i^2 * scale_i) * tint, windows (mask) show the world; row 0 = up, column 0 = back, to the right = clockwise"); PK.write_pack(f"{pub}/.pano.tmp", meta, ar, {}, gz=True); os.replace(f"{pub}/.pano.tmp", f"{pub}/pano.pack"); print("pano.pack", os.path.getsize(f"{pub}/pano.pack"), "bytes, open", float((1 - a).mean()), "scales", meta["scale"][:4])


if __name__ == "__main__":
    if "pack" in sys.argv: pack()
    else: render()
