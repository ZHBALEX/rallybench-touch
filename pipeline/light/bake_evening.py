"""Soft light of the last part of the stage under the evening sky of the last shot (Blender, graphics card): light of the clouds, and what trees and ground throw back of the low sun. The sun itself is not in it, the game adds it
with its shadows (pipeline/sun), and the disc that the camera sees is not either.
   ... --python pipeline/light/bake_evening.py -- part=volume,ground,floor [n=1500000] [spp=16] [batch=0,1,2] [gspp=1024]     -> BUILD_DIR/light/vol_evening_<k>.npz, ground_evening.npz, floor_evening.npz,
with the same contents as those of bake_volume.py, bake_ground.py and bake_floor.py, but s counts from S0. Then evening_pack.py."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import stage_scene as T, bpy, numpy as np, side_plan as PL
from stage_scene import R, log
import bake_volume as BV, bake_ground as BG
from evening_grid import S0, G0
from ref_evening import world
from grid import Grid


class Light:
    """Two bakes instead of one: clouds alone with all their light, sun alone without what comes straight from it."""
    def __init__(l): l.sun = world(False); l.bg = bpy.context.scene.world.node_tree.nodes["Background"].inputs[1]; l.power = l.bg.default_value
    def bake(l, o, w, h):
        l.sun.hide_render = True; l.bg.default_value = l.power; a = T.bake(o, w, h); l.sun.hide_render = False; l.bg.default_value = 0; b = T.bake(o, w, h, parts={"INDIRECT"}); print("clouds", a.mean((0, 1)).round(4).tolist(), "thrown back from the sun", b.mean((0, 1)).round(4).tolist(), flush=True); l.sun.hide_render = True; l.bg.default_value = l.power; return a, b


def save(name, **k): np.savez(f"{T.OUT}/{name}.tmp.npz", **k); os.replace(f"{T.OUT}/{name}.tmp.npz", f"{T.OUT}/{name}.npz"); log("saved", name)


if __name__ == "__main__":
    o = T.options(); part = o.get("part", "volume").split(","); n, spp = int(o.get("n", 1500000)), int(o.get("spp", 16)); PL.LIFT["hero"] = PL.LIFT["final"]                       # colours of the plants as in the last shot
    T.build(world=False); light = Light(); T.cycles(spp); g = T.Ground()
    if "volume" in part:
        for b in (int(x) for x in o.get("batch", "0,1,2").split(",")):
            s, d, h, P = BV.places(n, b * n, g, S0); log("batch", b, len(s), "places"); size = np.clip(h * .3, .008, .05); ob, w, ht = T.probes(np.repeat(P, 6, 0), np.tile(BV.SIX, (len(P), 1)), np.repeat(size, 6)); L, B = (x.reshape(-1, 3)[:len(P) * 6].reshape(-1, 6, 3) for x in light.bake(ob, w, ht)); T.remove(ob); near = np.zeros((len(P), 5), np.float32)
            for lo, hi, dist in BV.NEAR: k = np.nonzero((h >= lo) & (h < hi))[0]; T.cycles(16); ob, w, ht = T.probes(np.repeat(P[k], 5, 0), np.tile(BV.SIX[:5], (len(k), 1)), np.repeat(size[k], 5)); near[k] = T.bake(ob, w, ht, dist)[..., 0].reshape(-1)[:len(k) * 5].reshape(-1, 5); T.remove(ob)
            T.cycles(spp); print("mean per side, clouds", L.mean(0).round(4).tolist(), "sun", B.mean(0).round(4).tolist()); save(f"vol_evening_{b}", s=(s - S0).astype(np.float32), d=d.astype(np.float32), h=h.astype(np.float32), L=(L + B).astype(np.float16), B=B.astype(np.float16), near=np.round(near * 255).astype(np.uint8))
    [T.hide(x) for x in bpy.data.objects if x.name.startswith("DITCH")]                                 # the bed below the water in the ditch gets the light of the water's surface
    if "ground" in part:
        st, half = .125, 15.0; T.cycles(int(o.get("gspp", 1024))); ns, nd = int(round((R.L - G0) / st)), int(round(2 * half / st)); c = np.array([(-.5, -.5), (1.46, -.5), (-.5, 1.46)]); out = np.empty((2, ns, nd, 3), np.float16)
        for q in range(2):
            i = np.arange(ns * q // 2, ns * (q + 1) // 2); s, d = G0 + (i + .5) * st, (np.arange(nd) + .5) * st - half; P, X, Y = BG.surface(g, s, d); x, y = np.meshgrid(np.arange(len(i)), np.arange(nd), indexing="ij"); u = np.stack([y.ravel() + .5, x.ravel() + .5], 1)
            ob = T.triangles(np.stack([P + X * a[1] + Y * a[0] for a in c], 1), u[:, None] + c[None], nd, len(i)); out[:, i] = light.bake(ob, nd, len(i)); T.remove(ob)
        save("ground_evening", L=out[0] + out[1], B=out[1], texel=st, half=half)
    if "floor" in part:
        T.cycles(spp); G = Grid(); x = np.power(np.roots([1, 0, -1, -1]).real.max(), -np.arange(1.0, 3)); keep = []; m = int(o.get("floor", 2000000))
        for b in range(2):
            u = (.5 + np.outer(np.arange(b * m, (b + 1) * m, dtype=np.float64), x)) % 1.0; s, d = S0 + u[:, 0] * (R.L - S0), G.a * np.sinh(G.b * (G.D - 1) / 2 * (u[:, 1] * 2 - 1)); xy = R.xy(s, d); z = g(s, d, xy); far = np.full(m, 99.0); h = [np.nan_to_num(g(s, far, xy + a) - g(s, far, xy - a)) for a in ((.5, 0), (0, .5))]
            k = np.isfinite(z); N = np.stack([-np.clip(h[0], -1, 1), -np.clip(h[1], -1, 1), np.ones(len(z))], 1)[k]; N /= np.linalg.norm(N, axis=1, keepdims=True); P = np.concatenate([xy[k], z[k][:, None] + .015], 1); ob, w, ht = T.probes(P, N, .008); A, B = (v.reshape(-1, 3)[:len(P)] for v in light.bake(ob, w, ht)); T.remove(ob); keep.append(((s[k] - S0).astype(np.float32), d[k].astype(np.float32), (A + B).astype(np.float16)))
        s, d, L = (np.concatenate(q) for q in zip(*keep)); save("floor_evening", s=s, d=d, L=L)
