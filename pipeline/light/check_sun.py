"""Traced light at 60,000 places of a sunny stretch with the sun out, for test/light.html?view=places (Blender, graphics card, two minutes).
   ... --python pipeline/light/check_sun.py    -> BUILD_DIR/light/check_sun.npz: s, d, h and, for the six sides, closed (sky closed), glow (sun out, everything but its lamp: darker clouds, bright clouds around it), bounce (light of the lamp that lit trees and ground throw back)
Result that ambient.wgsl uses: the glow is 25 % of the clouds' light on the sides that look at the sun; the bounce only 3 to 6 % (28 % on the side that looks down), so it is left out."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import stage_scene as T, bake_volume as B, numpy as np
from stage_scene import E
import film_light as F

T.build(); g = T.Ground(); n = 60000; s, d, h, P = B.places(n * 7, 700_000_000, g); k = np.nonzero((s > 300) & (s < 560) & (np.abs(d) < 40))[0][:n]; s, d, h, P = s[k], d[k], h[k], P[k]; spp = int(T.options().get("spp", 256)); T.cycles(spp); u = F.SUN["hero"]
ob, w, ht = T.probes(np.repeat(P, 6, 0), np.tile(B.SIX, (len(P), 1)), np.repeat(np.clip(h * .3, .008, .05), 6)); light = lambda parts={"DIRECT", "INDIRECT"}: T.bake(ob, w, ht, parts=parts).reshape(-1, 3)[:len(P) * 6].reshape(-1, 6, 3); closed = light()
lamp = E.sun(azimuth=u["azimuth"], elevation=u["elevation"], power=u["power"], haze=u["haze"], color=tuple(u["color"]), size=u["size"], sky_gain=u["skyGain"]); lamp.hide_render = True; T.cycles(spp); glow = light()
lamp.hide_render = False; T.bpy.context.scene.world.node_tree.nodes["Background"].inputs[1].default_value = 0; T.cycles(spp); bounce = light({"INDIRECT"})
np.savez(f"{T.OUT}/check_sun.npz", s=s, d=d, h=h, closed=closed, glow=glow, bounce=bounce); T.log("saved", len(P))
for k, v in dict(closed=closed, glow=glow, bounce=bounce).items(): print(k, v[..., 0].mean(0).round(4))
