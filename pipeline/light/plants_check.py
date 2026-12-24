"""Colour and light of the plants in the game against the film, thing by thing: how much of the picture they cover, their base colour, the light on them, their gloss.

    blender -b --python pipeline/light/ref_views.py -- sky=0 parts=1 frames=30,150,270,420,495,528 w=960 h=540 spp=96      points of the film  -> BUILD_DIR/light/ref/p_0270.exr, names.json
    python pipeline/light/plants_check.py points 30,150,270,420,495,528                                                    small copies        -> BUILD_DIR/light/points_0270.npz
    node test/plants_lab/grab.mjs BUILD_DIR/light/grab 270                                                                 the same quantities of the game
    python pipeline/light/plants_check.py compare BUILD_DIR/light/grab 270 [by=region|kind|height]

light = light that is proportional to the base colour / base colour (irradiance / pi times the own visibility of the plant). film > game: brightness, colour as r/g and b/g."""
import json, os, re, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(HERE, "../lib")); DIR = os.path.join(os.environ["BUILD_DIR"], "light"); LUM = np.array([.2126, .7152, .0722])
KINDS = dict(trees=("spruce_edge", "spruce_deep", "pine", "birch"), bushes=("young_spruce", "small_birch", "rowan", "shrub", "sapling"), low=("grass_short", "grass_tall", "lingonberry", "blueberry", "heather", "fern", "bracken", "moss"), dead=("log", "stump", "root_plate", "boulder", "stone", "leaves", "leaf", "stick"))


def points(frame):
    """EXR of the film -> place, normal, base colour, light, gloss, names of material and object."""
    import OpenEXR
    c = {k: v.pixels for q in OpenEXR.File(os.path.join(DIR, "ref", f"p_{frame:04d}.exr"), separate_channels=True).parts for k, v in q.channels.items()}

    def g(names, a):
        for t in names:
            q = [next((v for k, v in c.items() if k.endswith(f"{t}.{x}")), None) for x in a]
            if all(v is not None for v in q): return np.stack(q, -1).astype(np.float32)
        raise KeyError((names, sorted(c)))
    rgb = lambda *n: g(n, "RGB"); D = rgb("Diffuse Color", "DiffCol"); E = rgb("Diffuse Direct", "DiffDir") + rgb("Diffuse Indirect", "DiffInd"); G = rgb("Glossy Color", "GlossCol") * (rgb("Glossy Direct", "GlossDir") + rgb("Glossy Indirect", "GlossInd")); idx = lambda *n: g(n, "X")[..., 0].round().astype(np.uint16)
    np.savez_compressed(os.path.join(DIR, f"points_{frame:04d}.npz"), all=rgb("Combined").astype(np.float16), pos=g(("Position",), "XYZ"), normal=g(("Normal",), "XYZ").astype(np.float16), base=D.astype(np.float16), light=E.astype(np.float16), gloss=G.astype(np.float16), mat=idx("Material Index", "IndexMA"), ob=idx("Object Index", "IndexOB")); print("points", frame, D.shape, flush=True)


def kind_of(name):
    n = re.sub(r"^\d+_", "", name.split(".")[0])
    for s in ("_hi", "_mid", "_far"): n = n.removesuffix(s)
    q = n.rsplit("_", 1)[0]; return q if any(q in v for v in KINDS.values()) else ""


def group(kind): return next((g for g, v in KINDS.items() if kind in v), "")


def stage(P):
    """(s, d) of places: nearest point of the centre line (needs FILM_DIR)."""
    from scipy.spatial import cKDTree
    sys.path.insert(0, os.path.join(os.environ["FILM_DIR"], "assets")); import route as R
    C = np.stack([R.X, R.Y], 1); i = cKDTree(C).query(np.nan_to_num(P[:, :2]))[1]; v = P[:, :2] - C[i]; return R.S[i] + (v * R.ahead(R.S[i])).sum(1), (v * R.right(R.S[i])).sum(1)


def film(frame, cam):
    z = np.load(os.path.join(DIR, f"points_{frame:04d}.npz")); names = json.load(open(os.path.join(DIR, "ref", "names.json"))); M, O_ = [""] + names["materials"], [""] + names["objects"]; ob, mat = z["ob"].ravel(), z["mat"].ravel(); hit = mat > 0; kinds = np.array([kind_of(n) for n in O_]); mats = np.array(M); f = lambda k: z[k].reshape(-1, 3).astype(np.float64)
    m = mats[mat]; solid = np.array([any(q in n for q in ("bark", "rock", "stone", "wood", "log")) for n in mats])[mat]; return dict(pos=f("pos"), normal=f("normal"), base=f("base"), light=f("light"), gloss=f("gloss"), kind=np.where(hit, kinds[np.minimum(ob, len(kinds) - 1)], ""), solid=solid, mat=m, hit=hit)


def game(folder, frame, step=2):
    cam = json.load(open(os.path.join(folder, f"{frame}.json"))); w, h = 1920, 1080; raw = lambda n, t: np.fromfile(os.path.join(folder, f"{frame}_{n}.bin"), t)
    def pick(a, c): whole = a.size == w * h * c; return a.reshape(h if whole else h // step, w if whole else w // step, c)[::step if whole else 1, ::step if whole else 1]          # the lab may have left out every second pixel
    g = lambda n: pick(raw(n, np.float16), 4)[..., :3].astype(np.float64).reshape(-1, 3); z = pick(raw("depth", np.float32), 1)[..., 0]
    y, x = np.mgrid[0:h:step, 0:w:step]; c = np.array(cam["camera"]); j = cam.get("jitter", (0, 0)); l = cam["near"] / np.maximum(z, 1e-9); a = (((x + .5) / w - j[0]) * 2 - 1) * cam["tanX"] * l; b = (1 - ((y + .5) / h - j[1]) * 2) * cam["tanY"] * l; P = c[12:15] + c[0:3] * a[..., None] + c[4:7] * b[..., None] - c[8:11] * l[..., None]
    from pack import read_pack
    names = scatter_names(); k = g("kind"); plant = k[:, 0].round() >= 1000; cls = (k[:, 0].round() - 1000).astype(int); v = np.where(plant, np.array([kind_of(n) or n for n in names] + [""])[np.minimum(k[:, 1].round().astype(int), len(names))], ""); B, L, G, T = g("base"), g("light"), g("gloss"), g("final")
    return dict(pos=P.reshape(-1, 3), normal=g("normal"), base=B, part=L, gloss=G, all=T, kind=v, solid=cls == 1, imp=plant & (cls == 2), vis=k[:, 2], hit=z.ravel() > 0, plant=plant)


def scatter_names():
    import struct, gzip
    b = open(os.path.join(HERE, "../../public/assets/stage/scatter.pack"), "rb").read(); n = struct.unpack("<I", b[4:8])[0]; h = b[8:8 + n]; return json.loads(h if h[:1] == b"{" else gzip.decompress(h))["meta"]["variants"]


def table(F, G, by):
    """Rows of (name, mask in the film, mask in the game)."""
    fmt = lambda c: f"{c @ LUM:.4f} {c[0] / max(c[1], 1e-9):.2f} {c[2] / max(c[1], 1e-9):.2f}"; out = []
    for name, mf, mg in by:
        if mf.sum() < 300 or mg.sum() < 300: continue
        bf, bg = F["base"][mf].mean(0), G["base"][mg].mean(0); pf, pg = (F["base"][mf] * F["light"][mf]).mean(0), G["part"][mg].mean(0); lf, lg = pf / bf, pg / bg; gf, gg = F["gloss"][mf].mean(0), G["gloss"][mg].mean(0); tf, tg = pf + gf, pg + gg; st = lambda a, b: f"{np.log2(max(b @ LUM, 1e-9) / max(a @ LUM, 1e-9)):+.2f}"
        out.append((name, f"{100 * mf.mean():.1f}>{100 * mg.mean():.1f}", f"{fmt(tf)} > {fmt(tg)}", st(tf, tg), f"{fmt(bf)} > {fmt(bg)}", st(bf, bg), f"{fmt(lf)} > {fmt(lg)}", st(lf, lg), f"{gf @ LUM:.4f}>{gg @ LUM:.4f}"))
    print(f"{'':26s} {'share %':>11s}  {'whole: brightness r/g b/g, film > game':>40s} stops  {'base colour':>40s} stops  {'light':>40s} stops  gloss"); [print(f"{a:26s} {b:>11s}  {c:>40s} {d}  {e:>40s} {f}  {g:>40s} {h}  {i}") for a, b, c, d, e, f, g, h, i in out]


def compare(folder, frame, by):
    G = game(folder, frame); F = film(frame, None); cam = json.load(open(os.path.join(folder, f"{frame}.json")))["camera"]; eye, fwd = np.array(cam[12:15]), -np.array(cam[8:11])
    for q in (F, G): q["l"] = (q["pos"] - eye) @ fwd; q["s"], q["d"] = stage(q["pos"]); q["side"] = np.where(q["d"] < 0, "left", "right"); q["group"] = np.array([group(k) for k in q["kind"]]) if len(q["kind"]) < 1000 else np.vectorize(group, otypes=[object])(q["kind"]).astype(str); q["on"] = q["hit"] & (q["group"] != "")
    rows = []
    if by == "region":
        for side in ("left", "right"):
            for z, (a, b) in dict(near=(0, 25), mid=(25, 60), far=(60, 900)).items():
                for g in KINDS:
                    for solid in (False, True): m = [q["on"] & (q["side"] == side) & (q["l"] >= a) & (q["l"] < b) & (q["group"] == g) & (q["solid"] == solid) for q in (F, G)]; rows.append((f"{side} {z} {g} {'solid' if solid else 'leaves'}", *m))
    if by == "kind":
        for g, v in KINDS.items():
            for k in v:
                for solid in (False, True): m = [q["on"] & (q["kind"] == k) & (q["solid"] == solid) for q in (F, G)]; rows.append((f"{k} {'solid' if solid else 'leaves'}", *m))
    if by == "lod":
        for g in ("trees", "bushes"):
            for a, b in ((0, 15), (15, 30), (30, 45), (45, 60), (60, 90), (90, 140), (140, 300)): m = [q["on"] & (q["group"] == g) & (q["l"] >= a) & (q["l"] < b) for q in (F, G)]; rows.append((f"{g} {a}-{b} m", *m))
    rows.append(("all plants", F["on"], G["on"])); print(f"\nframe {frame}   {os.path.basename(folder)}"); table(F, G, rows)


if __name__ == "__main__":
    a = [x for x in sys.argv[1:] if "=" not in x]; o = dict(x.split("=", 1) for x in sys.argv[1:] if "=" in x)
    if a[0] == "points": [points(int(f)) for f in a[1].split(",")]
    if a[0] == "compare": [compare(a[1], int(f), b) for f in a[2].split(",") for b in o.get("by", "region").split(",")]
