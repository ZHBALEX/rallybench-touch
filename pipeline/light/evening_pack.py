"""Everything of the evening for the game -> public/assets/sky/evening.pack, and the picture of the light on the ground with one more strip -> public/assets/stage/ground_light.avif. Plain Python.
   FILM_DIR=... BUILD_DIR=... python pipeline/light/evening_pack.py [part=maps,light,ground] [out=folder of the assets]
The maps (clouds, banks of mist) need only the film's numbers; light needs vol_evening_*.npz and floor_evening.npz, ground needs ground_evening.npz and ground_fit.npz (bake_evening.py, fit_ground.py).
Parts that are left out are taken from the pack that is there."""
import glob, json, os, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path[:0] = [HERE, os.path.join(HERE, "..", "lib")]
import numpy as np, evening as V, hdr
from evening_grid import S0, G0, STEP, NODES
from grid import Grid, Normal
from pack import read_pack, write_pack

W, H, REACH = 2048, 1024, 1 / (.012 + .055)                                                            # picture of the clouds: the plane on which the film lays them, out to the horizon


def clouds():
    """Clouds on their plane: across (columns, -REACH .. REACH) and along the direction of the sun (rows, the same x .62). Every texel is the mean of its area; near the horizon, where a pixel of the screen covers many texels, the mean over .0005 rad."""
    h = np.arctan2(V.DIR[0], V.DIR[1]); out = np.empty((H, W), np.float32); x = ((np.arange(W) + .5) / W * 2 - 1) * REACH; y = ((np.arange(H) + .5) / H * 2 - 1) * REACH; rng = [(-1 / 3, -1 / 3), (1 / 3, -1 / 3), (0, 0), (-1 / 3, 1 / 3), (1 / 3, 1 / 3)]
    for r in range(0, H, 32):
        X, Y = np.meshgrid(x, y[r:r + 32]); q = np.hypot(X, Y); long = .00025 * q ** 2; n = max(1, int(np.ceil(long.max() / (REACH / W)))); s = 0.0
        for a, b in rng:
            for k in range(n): t = 1 + long / np.maximum(q, 1e-6) * ((k + .5) / n * 2 - 1); f = V.noise(np.stack([(X + a * 2 * REACH / W) * t, (Y + b * 2 * REACH / H) * t * .62, np.full(X.shape, V.SKY["seed"])], -1), V.SKY["scale"], 7.0, .56, .35); s = s + V.smooth(f, V.SKY["cover"] - .09, V.SKY["cover"] + .15)
        out[r:r + 32] = s / (n * len(rng))
    return out


def banks():
    f = np.load(os.path.join(os.environ["FILM_DIR"], "sim/env_open.npz")); w, h = f["open"].shape; X, Y = np.meshgrid(float(f["x0"]) + (np.arange(w) + .5) * 3, float(f["y0"]) + (np.arange(h) + .5) * 3); return V.banks(np.stack([X, Y], -1))


def volume(B, ratio):
    """The same fit as fit_volume.py and fit_ground.py, on the nodes of the last part alone. The first 24 m pass from the closed volume, made as dark as this sky (ratio), to it: the game uses that one further back."""
    from fit_volume import load
    from make_pack import shorter
    g = Grid(S=NODES, ds=STEP); f = Normal(g, 18), Normal(g, 18); files = sorted(glob.glob(f"{B}/vol_evening_[0-9]*.npz"))
    for i, p in enumerate(files): s, d, h, L, w = load(p); f[i % 2].add(s, d, h, L.reshape(len(s), 18), w)
    if f[1].count: a, b = (x.solve(.02).reshape(g.shape + (6, 3))[..., 1] for x in f); k = np.abs(g.d) < 40; print("noise of the values, rms / mean per side", (np.sqrt((((a - b) / 2)[:, k] ** 2).mean((0, 1, 2))) / a[:, k].mean((0, 1, 2))).round(4).tolist())
    f[0].A += f[1].A; f[0].B += f[1].B; v = np.maximum(f[0].solve(.02).reshape(g.shape + (6, 3)), 0); z = np.load(f"{B}/floor_evening.npz"); G = Grid(S=NODES, ds=STEP, H=2); q = Normal(G, 3); L = z["L"].astype(np.float32); k = L.max(1) > 1e-5; q.add(z["s"][k], z["d"][k], np.zeros(int(k.sum())), L[k])
    low = np.maximum(q.solve(.1).reshape(G.shape + (3,))[:, :, 0], 0); n, k = round(S0 / STEP), V.smooth(np.arange(13.0), 0, 12); mix = lambda a, b: b[:13] + (a[n:n + 13] * ratio - b[:13]) * (1 - k.reshape((13,) + (1,) * (b.ndim - 1)))
    v[:13] = mix(np.load(f"{B}/vol_fit.npz")["V"], v); low[:13] = mix(np.load(f"{B}/ground_fit.npz")["floor"], low)
    T = np.zeros((6, g.H + 1, g.D, g.S, 3), np.float32); T[:, :g.H] = v.transpose(3, 2, 1, 0, 4); T[5, g.H] = low.transpose(1, 0, 2); print(len(files), "batches, mean per side on the road", v[:, 19, 1].mean(0).round(4).tolist()); return shorter(hdr.rgb9e5(T.reshape(-1, g.D, g.S, 3)))


def ground(B, A, up, open_, quality):
    """The four strips of fit_ground.py and the fifth one under the evening sky, as sqrt(light / up)."""
    from fit_ground import gauss, JOINT
    from PIL import Image
    z = np.load(f"{B}/ground_evening.npz"); L, texel, half = z["L"].astype(np.float32), float(z["texel"]), float(z["half"]); bad = ~np.isfinite(L).all(-1) | (L.max(-1) < 1e-5); bad[:, np.abs(np.abs((np.arange(L.shape[1]) + .5) * texel - half) - JOINT) < texel / 2] = True
    w = gauss((~bad)[..., None].astype(np.float32), 1.5); L = np.where(bad[..., None], gauss(np.where(bad[..., None], 0, L), 1.5) / np.maximum(w, 1e-6), L); F = np.load(f"{B}/ground_fit.npz"); m = json.loads(str(F["meta"])); old = F["q"][:m["strips"] * m["rows"]]; n = old.shape[1]
    r, c = m["rows"], np.arange(192); s = G0 + (c + .5) * texel; j = (s // m["length"]).astype(int); near = np.stack([old[a * r:(a + 1) * r, round((x - a * m["length"]) / texel - .5) + m["pad"]] for a, x in zip(j, s)]) ** 2 * open_; L[:192] = near + (L[:192] - near) * V.smooth(c + .5, 16, 192)[:, None, None]      # the first 24 m pass from the closed picture to this one
    q = np.sqrt(np.maximum(L / up, 0)); first = round((G0 - (1604 - m["length"])) / texel) + m["pad"]; assert abs(first) < 1e-6, first; i = np.clip(np.arange(n), 0, len(q) - 1); q = q[i].transpose(1, 0, 2); print("ground: black texels", float(bad.mean()), "share above 1", float((q > 1).any(-1).mean()), "largest", float(q.max()))
    im = Image.fromarray(np.round(np.clip(np.concatenate([old, q]), 0, 1) * 255).astype(np.uint8)); f = os.path.join(A, "stage/ground_light.avif"); im.save(f + ".tmp.avif", quality=quality, subsampling="4:4:4", speed=4); os.replace(f + ".tmp.avif", f); print("ground", im.size, os.path.getsize(f)); return m["strips"] + 1


if __name__ == "__main__":
    o = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a); B = os.path.join(os.environ["BUILD_DIR"], "light"); A0 = os.path.join(HERE, "../../public/assets"); A = o.get("out", A0); p = os.path.join(A, "sky/evening.pack"); part = o.get("part", "maps,light,ground").split(","); meta, arrays = {}, {}; raw = os.path.join(B, "evening_raw.pack")
    if os.path.exists(raw): meta, arrays = read_pack(raw); arrays = {k: np.array(v) for k, v in arrays.items()}
    d, dw = hdr.directions(1024, 2048); s = V.sky(d); s *= d[..., 2:] > 0; up = hdr.irradiance(s, d, dw, [0, 0, 1]); top = np.array([.24, .20, .20])                                       # top: number behind the square roots of the ground, above the brightest place
    if "maps" in part: t = time.time(); arrays["clouds"] = np.round(np.clip(clouds(), 0, 1) * 255).astype(np.uint8); arrays["banks"] = np.round(np.clip(banks(), 0, 1) * 255).astype(np.uint8); print("maps", f"{time.time() - t:.0f} s", arrays["clouds"].mean() / 255)
    if "light" in part: arrays["amb"] = volume(B, up / np.array(read_pack(os.path.join(A0, "sky/sky.pack"))[0]["openUp"])); meta["amb"] = dict(s0=S0, ds=STEP, S=NODES)
    if "ground" in part: meta["ground"] = dict(s0=1604 - 508, strips=ground(B, A, top, up, int(o.get("quality", 85))), top=top.tolist())
    meta.update(up=up.tolist(), clouds=dict(reach=REACH, across=float(np.cos(np.arctan2(V.DIR[0], V.DIR[1]))), use="direction (x, y, z): w = max(z, .012) + .055; column = across / w, row = towards the sun / w, -reach .. reach"), sun=V.SUN)
    write_pack(raw, meta, arrays); write_pack(p + ".tmp", meta, arrays); subprocess.run(["node", os.path.join(HERE, "../lib/squeeze.mjs"), p + ".tmp", p + ".2"], check=True); os.replace(p + ".2", p); os.remove(p + ".tmp"); print({k: v.shape for k, v in arrays.items()}, os.path.getsize(p), "bytes; open plate", up.round(4))
