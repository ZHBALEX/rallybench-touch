"""Puts the light of the stage together: light volume, openness for the fog, light on the ground -> public/assets/stage/light.pack and ground_light.avif.
   FILM_DIR=... BUILD_DIR=... python pipeline/light/make_pack.py [volume=vol_fit.npz] [ground=ground_fit.npz] [out=folder]
volume: npz with V (S, D, H, 6, 3) irradiance / pi, made by fit_volume.py; ground: npz with q (rows, 4096, 3) = square root of the ratio, made by fit_ground.py. A missing file leaves its part out."""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path[:0] = [HERE, os.path.join(HERE, "..", "lib")]
import numpy as np
from grid import Grid
from hdr import rgb9e5
from pack import write_pack, read_pack
import film_light as F


SHARE = .42                                                                                             # light on the ground / light from above just over the plants, mean of the wood beside the road


def shorter(u, bits=7):
    """The three 9 bit numbers rounded to fewer bits (largest one of a value: 64..127 steps, error .3 %), so that the file packs better."""
    q = 1 << (9 - bits); out = u & 0xF8000000
    for sh in (0, 9, 18): m = (u >> sh) & 511; out |= np.minimum((m + q // 2) // q * q, 512 - q).astype(np.uint32) << sh
    return out.astype(np.uint32)


def main():
    o = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a); B = os.path.join(os.environ["BUILD_DIR"], "light"); A = os.path.join(HERE, "../../public/assets"); out = o.get("out", os.path.join(A, "stage")); meta, arrays = {}, {}; os.makedirs(out, exist_ok=True)
    up = read_pack(os.path.join(A, "sky/sky.pack"))[0]["openUp"]
    q = np.load(os.path.join(os.environ["FILM_DIR"], "sim/env_open.npz")); a = q["open"].T; step = float(q["step"]) if "step" in q else 3.0; arrays["open"] = np.round(np.clip(a, 0, 1) * 255).astype(np.uint8)      # rows = y
    h, w = a.shape; meta["open"] = dict(x0=float(q["x0"]), y0=float(q["y0"]), step=step, scale=1 / 255, w=w, h=h, use="sample at uv = (xy - (x0, y0)) / (step w, step h), linear, clamped"); P = [0.0] * 32; P[16:20] = [meta["open"]["x0"], meta["open"]["y0"], 1 / (step * w), 1 / (step * h)]; P[20:32] = [1604, 1, 1, 0, 0, .5, 0, .5, *up, F.SUN["hero"]["haze"]]
    p = os.path.join(B, o.get("volume", "vol_fit.npz"))
    if os.path.exists(p):
        z = np.load(p); g = Grid(**json.loads(str(z["grid"]))); V = np.maximum(z["V"], 0); T = np.zeros((6, g.H + 1, g.D, g.S, 3), np.float32); T[:, :g.H] = V.transpose(3, 2, 1, 0, 4); T[5, g.H] = np.load(os.path.join(B, o.get("ground", "ground_fit.npz")))["floor"].transpose(1, 0, 2); arrays["amb"] = shorter(rgb9e5(T.reshape(-1, g.D, g.S, 3))); P[:16] = g.params(); P[14] = SHARE      # order of the texture: x = s, y = d, z = side * (H + 1) + h
        meta["amb"] = dict(g.meta(), layout="[6 * (H + 1), D, S] = depth, height, width of the 3D texture rgb9e5ufloat, sides +X -X +Y -Y +Z -Z with H heights and a spare layer each, last layer of all: light on the ground", unit="irradiance / pi in film units, light that arrives from that side, sky closed (sun off)")
    p = os.path.join(B, o.get("ground", "ground_fit.npz"))
    if os.path.exists(p):
        z = np.load(p); q = z["q"]; G = json.loads(str(z["meta"])); from PIL import Image; im = Image.fromarray(np.round(np.clip(q, 0, 1) * 255).astype(np.uint8)); f = os.path.join(out, "ground_light.avif"); im.save(f + ".tmp.avif", quality=int(o.get("quality", 85)), subsampling="4:4:4", speed=4); os.replace(f + ".tmp.avif", f)
        L, texel, pad, rows, strips, half = (G[k] for k in ("length", "texel", "pad", "rows", "strips", "half")); W = q.shape[1]; P[20:28] = [L, 1 / strips, 1 / texel, G["use"], 1 / (texel * W), pad / W, 1 / (texel * rows), half / (texel * rows)]; meta["ground"] = dict(G, encoding="light = up * v * v, v = 0..1 of the picture", up=up); print("ground", im.size, os.path.getsize(f))
    meta["params"] = [float(x) for x in P]; meta["fog"] = F.meta(); t = os.path.join(out, "light.tmp"); write_pack(t, meta, arrays); subprocess.run(["node", os.path.join(HERE, "../lib/squeeze.mjs"), t, t + "2"], check=True); os.replace(t + "2", os.path.join(out, "light.pack")); os.remove(t); print(list(arrays), os.path.getsize(os.path.join(out, "light.pack")))


if __name__ == "__main__": main()
