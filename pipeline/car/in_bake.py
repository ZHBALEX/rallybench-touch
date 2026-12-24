"""Bakes the materials of the film into the atlases (one call per picture for a whole set). Pictures are written top row first:
BUILD_DIR/car_in/bk_<set>_<what>.npy: base u8 sRGB · orm u8 (coat, roughness, metal) · extra u8 (sheen, specular level, coat roughness) · nrm u16 octahedral world normal with bump · smooth u16 the same without bump · ao u8 · emit f2
Usage: blender -b --python in_bake.py -- [sets=...] [what=base,nrm,...] [spp=16] [size=4096]"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import in_joined as J, in_mats as X
from in_scene import *

SIZE = dict(cabin=4096, driver=4096, wheel=2048)


def oct16(n): n = n / np.maximum(np.abs(n).sum(-1, keepdims=True), 1e-9); x, y = n[..., 0], n[..., 1]; f = n[..., 2] < 0; a = np.where(f, (1 - np.abs(y)) * np.where(x >= 0, 1, -1), x); b = np.where(f, (1 - np.abs(x)) * np.where(y >= 0, 1, -1), y); return np.round((np.stack([a, b], -1) * .5 + .5) * 65535).astype("u2")
def srgb(x): x = np.clip(x, 0, 1); return np.where(x < .0031308, x * 12.92, 1.055 * np.power(np.maximum(x, 1e-9), 1 / 2.4) - .055)
def u8(x): return np.round(np.clip(x, 0, 1) * 255).astype("u1")


def main():
    a = args(); sets = a.get("sets", "cabin,driver,wheel").split(","); what = a.get("what", ",".join(X.WHAT)).split(","); S = load(); sc = J.gpu(int(a.get("spp", 16))); R = J.replace(S, sets); bake = sc.render.bake; bake.margin = 0; bake.use_clear = True; bake.target = "IMAGE_TEXTURES"; sc.world = bpy.data.worlds.new("w")
    for s in sets:
        o, sw = R[s]; n = int(a.get("size", SIZE[s])); im = bpy.data.images.new("t", n, n, alpha=True, float_buffer=True, is_data=True); bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o; o.data.uv_layers.active = o.data.uv_layers["atlas"]
        for m in sw: t = m["mat"].node_tree.nodes.new("ShaderNodeTexImage"); t.image = im; m["mat"].node_tree.nodes.active = t
        for w in what:
            X.show(sw, w); sc.cycles.samples = int(a.get("spp", 16)) * (4 if w == "ao" else 1); t0 = time.time(); bpy.ops.object.bake(type="EMIT", uv_layer="atlas"); px = np.empty(n * n * 4, "f4"); im.pixels.foreach_get(px); px = px.reshape(n, n, 4)[::-1]; c = px[..., :3]
            q = dict(base=lambda: u8(srgb(c)), orm=lambda: u8(c), extra=lambda: u8(c), nrm=lambda: oct16(c * 2 - 1), smooth=lambda: oct16(c * 2 - 1), ao=lambda: u8(c[..., 0]), emit=lambda: c.astype("f2"))[w](); np.save(f"{OUT}/bk_{s}_{w}.npy", q); log(s, w, "%.1f s" % (time.time() - t0), "filled %.1f %%" % (100 * (px[..., 3] > 0).mean()), "mean", c[px[..., 3] > 0].mean(0), "max", c.max((0, 1)))
            if w == "smooth": np.save(f"{OUT}/bk_{s}_mask.npy", c.max(-1) > 0)                       # texels that got a value


main()
