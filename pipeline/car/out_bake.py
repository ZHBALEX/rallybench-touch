"""Step 5: bakes the film's materials into the atlas. The full mesh of the film is baked, not the reduced one, so nothing has to be projected.

Reads charts.npz, atlas.npz, writes bake_base.exr (linear RGB, A = share of the texel that is covered), bake_orm.exr, bake_cov.exr, bake_nrm.exr (car space, .5 + .5 n), bake_ao.exr.
    blender -b --python pipeline/car/out_bake.py -- size=4096 ss=2 samples=8 what=base,orm,cov,nrm,ao"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
import bpy

HUBX = .78


def load():
    """Joined full mesh in painting order: what lies on top comes last. Returns arrays."""
    z = dict(np.load(path("charts.npz"))); z["uv"] = np.load(path("atlas.npz"))["uv"]; names = [str(n) for n in z["names"]]; P = z["V"][z["T"]]; c = P.mean(1); N = z["CN"].mean(1); h = np.where(z["role"] == 1, 10 + c[:, 1], 0.0); nx = np.bincount(z["chart"], np.abs(N[:, 0])) / np.bincount(z["chart"])
    for s, x in (("FL", -HUBX), ("FR", HUBX)): k = z["obj"] == names.index("TYRE_" + s); h[k] = np.where(nx[z["chart"][k]] > .6, np.abs(c[k, 0] - x), np.hypot(c[k, 1] - 1.23, c[k, 2] - .325)) + (z["role"][k] == 1)
    o = np.argsort(h, kind="stable"); o = o[~np.array([n.startswith("DEMISTER") for n in names])[z["obj"][o]]]                 # the wires in the rear window are thinner than a texel: out_pack.py draws them
    for k in ("T", "CN", "mi", "obj", "role", "hero", "seen", "src", "chart", "uv", "uv_ATLAS", "uv_METRIC", "uv_UVMap"): z[k] = z[k][o]
    return z


def joined(z, mats, name="OUT", keep=None):
    k = slice(None) if keep is None else keep; f = z["uv"][k] * [1, -1] + [0, 1]; return build(name, z["V"], z["T"][k], z["CN"][k], {"GAME": f, "ATLAS": z["uv_ATLAS"][k], "METRIC": z["uv_METRIC"][k], "UVMap": z["uv_UVMap"][k]}, mats, z["mi"][k], {"rest": z["rest"], "DEPTH": z["depth"]})


def shrink(a, ss):
    """(h ss, w ss, 4) -> mean over the covered part of every texel, A = covered share."""
    if ss == 1: return a
    h, w = a.shape[0] // ss, a.shape[1] // ss; m = (a[..., 3:] > 0).astype(np.float32); s = (a[..., :3] * m).reshape(h, ss, w, ss, 3).sum((1, 3)); c = m.reshape(h, ss, w, ss, 1).sum((1, 3)); return np.concatenate([s / np.maximum(c, 1), c / ss ** 2], -1)


if __name__ == "__main__":
    o_ = args(size=4096, ss=2, samples=8, what="base,orm,cov,nrm,ao"); S, ss = int(o_["size"]), int(o_["ss"]); open_car(); z = load(); names = [str(n) for n in z["names"]]; mats = [bpy.data.materials[str(n)] for n in z["mats"]]; M = [Mat(m) for m in mats]
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    ob = joined(z, mats); uv_active(ob, "GAME"); log("device", cycles(o_["samples"], 0), len(z["T"]), "triangles"); w = bpy.context.scene.world
    for what in o_["what"].split(","):
        if what == "ao": continue
        for m in M: view_channels(m, what)
        im = image("b", S * ss, alpha=True); bake(ob, im, "EMIT", int(o_["samples"])); a = shrink(pixels(im), ss); bpy.data.images.remove(im); save_exr(path(f"bake_{what}.exr"), a if what in ("base", "cov") else a[..., :3]); log(what, "covered", round(float((a[..., 3] > 0).mean()), 3))
    if "ao" in o_["what"]:
        # occlusion from things nearer than 2 cm, with every triangle of the film car in the way
        s = np.load(path("source.npz")); k = np.ones(len(s["T"]), bool); k[z["src"][z["src"] >= 0]] = False; names_ = [str(n) for n in s["names"]]; k &= ~np.array([base_name(n).startswith(LAMP_INSIDE + ("GLASS_", "DECAL_", "MUDFLAP", "INTAKE_MESH", "DUCT_MESH", "DEMISTER")) for n in names_])[s["obj"]]; build("REST", s["V"], s["T"][k], None)

        def ao(n, l): a = n.new("ShaderNodeAmbientOcclusion"); a.samples = 16; a.inputs["Distance"].default_value = .02; return a.outputs["AO"]
        f = flat_material("AO", ao)
        for i in range(len(ob.data.materials)): ob.data.materials[i] = f
        im = image("b", S, alpha=True); bake(ob, im, "EMIT", 24); save_exr(path("bake_ao.exr"), pixels(im)[..., :1]); log("ao")
