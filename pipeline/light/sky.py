"""The film's sky and fog constants -> public/assets/sky/sky.pack. Plain Python with numpy.
   FILM_DIR=... python pipeline/light/sky.py [out.pack]"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path[:0] = [HERE, os.path.join(HERE, "..", "lib")]
import numpy as np, hdr, film_light as F
from pack import write_pack

if __name__ == "__main__":
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "../../public/assets/sky/sky.pack"); H, W = 1024, 2048
    a = hdr.read_hdr(os.path.join(os.environ["FILM_DIR"], "assets/tex/sky_mud_road_4k.hdr"))
    # the mix with the fog colour bends strongly near the horizon: evaluate it on the fine grid, then average
    d, dw = hdr.directions(*a.shape[:2]); L = F.sky_mix(a * F.SKY["strength"], d[..., 2]); w = np.broadcast_to(dw, L.shape[:2])[..., None]
    k = a.shape[0] // H; box = lambda v: v.reshape(H, k, W, k, -1).sum((1, 3)); S = (box(L * w) / box(w)).astype(np.float32)
    code = hdr.rgb9e5(S); back = hdr.rgb9e5_decode(code); print("rgb9e5 error, max relative", np.abs(back / S - 1).max().round(5))
    sh = hdr.sh_irradiance(L, d, dw); up = L * (d[..., 2:] > 0); shu = hdr.sh_irradiance(up, d, dw); axes = np.concatenate([np.eye(3), -np.eye(3)])[[0, 3, 1, 4, 2, 5]]; six = np.array([hdr.irradiance(L, d, dw, n) for n in axes]); openup = six[4]
    fit = hdr.sh9(axes) @ sh; print("irradiance/pi towards +X -X +Y -Y +Z -Z\n", six.round(4), "\nfrom sh\n", fit.round(4))
    meta = dict(
        width=W, height=H, scale=1.0,
        layout="equirectangular, row 0 = up (+Z). u = .5 - atan2(dir.y, dir.x) / (2 pi), v = .5 - asin(dir.z) / pi, dir = unit vector in the world. Radiance in film units, sun off; the mix with the fog colour near the horizon is already in the picture (below the horizon it is the fog colour alone).",
        sh=dict(basis="real, normalised: .282095, .488603 y, .488603 z, .488603 x, 1.092548 xy, 1.092548 yz, .315392 (3zz-1), 1.092548 xz, .546274 (xx-yy)", use="irradiance / pi of the open sky on a plate with the normal n = sum sh[i] * basis_i(n); the cosine lobe is included. sh = whole sphere as in the film (fog colour below the horizon), sh_up = upper half alone"),
        openUp=[float(v) for v in openup], six=[[float(v) for v in q] for q in six], film=F.meta())
    n = write_pack(out + ".tmp", meta, dict(rgb9e5=code, sh=sh.astype(np.float32), sh_up=shu.astype(np.float32)), gz=True); os.replace(out + ".tmp", out); print(out, n, "bytes; irradiance / pi of an open horizontal plate:", openup)
