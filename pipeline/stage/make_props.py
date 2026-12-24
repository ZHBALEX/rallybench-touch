"""stage/props.pack + props_base.avif, props_nrm.avif, props_orm.avif: posts, snow poles, tape, arrow boards, signs, fences, culverts and timber of the whole stage.

    FILM_DIR=… BUILD_DIR=… python pipeline/stage/make_props.py        after props_bake.py (Blender) and make_track.py
    python pipeline/stage/publish.py props.pack props_base.avif props_nrm.avif props_orm.avif        when the first line ran on another computer

Places and shapes come from the film's own props.build (props_things.json), surfaces from the bake (props_bake.npz). The format is described in docs/stage.md."""
import json, os
import numpy as np
from PIL import Image
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree
from film import BUILD, R, oct_encode, publish, read_pack, sd, snorm
import ends as ENDS, props_shapes as S, race as RACE, side_plan as PL

SIZE, PAD, NODE = 2048, 8, 50.0; things = json.load(open(os.path.join(BUILD, "props_things.json"))); baked = np.load(os.path.join(BUILD, "props_bake.npz")); mat = lambda t: np.array(t, float).reshape(4, 4); at = lambda M, p=(0, 0, 0): M[:3, :3] @ np.asarray(p, float) + M[:3, 3]

# ================================================================ breakable pieces = entries of `solids` in track.pack
tm, ta = read_pack(os.path.join(BUILD, "track.pack")); solids = ta["solids"]; TYPE = {n: i for i, n in enumerate(tm["solidTypes"])}; trees = {t: (np.nonzero(solids[:, 4] == i)[0], cKDTree(solids[solids[:, 4] == i][:, :2])) for t, i in TYPE.items() if (solids[:, 4] == i).any()}
pieces = []; far = []


def piece(kind, M, top, half):
    """Number of a thing that can be knocked over (from 1; 0 = stands firm). top = its upper end (height or point), half = half of its width across x."""
    foot = at(M); q = M[:3, :3]; d, i = trees[kind][1].query(foot[:2]); far.append(d); pieces.append((*foot, trees[kind][0][i], TYPE[kind], half, *(q @ np.array(top if np.ndim(top) else (0, 0, top), float)), *(q @ [1.0, 0, 0]))); return len(pieces)


# ================================================================ meshes
soup = {0: [], 1: []}                                                                     # lod -> (part in world space, piece, height of the ground, sky visibility per vertex or None)
def add(lod, parts, M, k=0, ground=None, vis=None): [soup[lod].append((p.moved(M), k, M[2, 3] if ground is None else ground, None if vis is None else vis[i])) for i, p in enumerate(parts)]


behind = []                                                                                # posts, poles and culverts behind the start and behind the finish
for end in (1, 2):
    for n, t in things.items():
        if t["kind"] in ("post", "pole", "culvert"):
            M = mat(t["M"]); c = ENDS.along(float(sd(M[None, :2, 3])[0][0]), end)[0]
            if c <= ENDS.FURNITURE and -ENDS.over(M[:2, 3], end) > .35: behind.append((n, {**t, "M": ENDS.matrix(M, end).ravel().tolist()}))

rng = np.random.default_rng(84)
for n, t in [*things.items(), *behind]:
    kind = t["kind"]
    if kind == "post": M = mat(t["M"]); k = piece("post", M, 1.0, .0525); [add(l, S.post(l), M, k) for l in (0, 1)]
    elif kind == "arrow": s = int(n.split("_")[1]); side = next(q for a, _, q in PL.BOARDS if a == s); M = mat(t["M"]); k = piece("board", M, 1.18, .31); [add(l, S.board(side, l), M, k) for l in (0, 1)]
    elif kind == "sign": what = n.split("_")[1]; M = mat(t["M"]); k = piece("sign", M, 2.34 if what == "moose" else 2.17, .444 if what == "moose" else .28); [add(l, S.sign(what, l), M, k) for l in (0, 1)]
    elif kind == "pole":
        M = mat(t["M"]); cane, red, band = (np.array(r["path"]) for r in t["rods"]); h = red[-1, 2]; k = piece("pole", M, red[-1], .0135); [add(l, S.pole(h, cane[-1, 2], band[0, 2], red[-1, :2], l), M, k) for l in (0, 1)]
    elif kind == "fence":
        P = [mat(p["M"]) for p in t["posts"]]; ks = [piece("fence", M, p["h"], .05) for M, p in zip(P, t["posts"])]; lines = [np.array(w) for w in things["wires_" + n.split("_")[1]]["lines"]]
        for M, k, p in zip(P, ks, t["posts"]): isl, turn = f"wood_{rng.integers(4)}", rng.uniform(0, S.TAU); add(0, [S.fence_post(p["h"], isl, 10, turn)], M, k); add(1, [S.fence_post(p["h"], isl, 4, turn, 1)], M, k)
        for j in range(len(P) - 1):
            g = (P[j][2, 3] + P[j + 1][2, 3]) / 2; q = [w[4 * j:4 * j + 5] for w in lines]; add(0, [S.wire(x, np.linspace(0, 1, 5)) for x in q], np.eye(4), ks[j], g); add(1, [S.wire(x[[0, 2, 4]], (0, .5, 1)) for x in q], np.eye(4), ks[j], g)
    elif kind == "stakes":
        P = [mat(p["M"]) for p in t["posts"]]; ks = [piece("tape", M, 1.15, .0135) for M in P]
        for M, k in zip(P, ks): isl, u = f"wood_{rng.integers(4)}", rng.uniform(0, .7); add(0, [S.stake(isl, 6, u)], M, k); add(1, [S.stake(isl, 4, u)], M, k)
        for j, q in enumerate(things["tape_" + n.split("_")[1]]["spans"]): g = (P[j][2, 3] + P[j + 1][2, 3]) / 2; add(0, [S.tape(q["V"], q["along"])], np.eye(4), ks[j], g); add(1, [S.tape(q["V"], q["along"], 5)], np.eye(4), ks[j], g)
    elif kind == "culvert":
        M = mat(t["M"])
        for l in (0, 1):
            h = things[f"head_{l}"]; q = S.head(h["V"], h["F"])
            for p in q: p.V[:, 0] *= t["w"] / h["w"]
            add(l, q + (S.pipe() if not l else []), M, 0, M[2, 3] - .5)
    elif kind == "timber":
        M = mat(t["M"]); logs = []; ends = []
        for i, g in enumerate(t["logs"]): m = mat(g["M"]); V = np.array(g["V"]) @ m[:3, :3].T + m[:3, 3]; logs.append(V); c = V.mean(1); ends.append((c[0], c[-1], np.linalg.norm(V[0] - c[0], axis=1).mean()))
        ends += [(np.array([-2.3, y, .06]), np.array([2.3, y, .06]), .067) for y in (-1.1, 1.1)]; A, B, C = (np.array([e[i] for e in ends]) for i in range(3)); D = B - A; Ln = np.linalg.norm(D, axis=1); D /= Ln[:, None]
        u, a = (np.arange(128) + .5) / 128, np.arange(128) * .618034 % 1 * S.TAU; ray = np.stack([np.sqrt(u) * np.cos(a), np.sqrt(u) * np.sin(a), np.sqrt(1 - u)], 1)

        def sky(p):
            """Share of the sky that the points of the stack see past the other logs (rays against cylinders)."""
            out = np.empty(len(p.V))
            for i in range(0, len(p.V), 64):
                v, n = p.V[i:i + 64], p.N[i:i + 64]; f = np.array([(*S.frame(q), q) for q in n]); d = np.einsum("rk,vkx->vrx", ray, f); o = (v + n * .004)[:, None] - A; od, dd = (o * D).sum(-1), d @ D.T; ox = o - od[..., None] * D
                aa = 1 - dd * dd + 1e-9; bb = np.einsum("vrx,vcx->vrc", d, ox); cc = ((ox * ox).sum(-1) - C ** 2)[:, None]; q = bb * bb - aa * cc; h = (-bb - np.sqrt(np.maximum(q, 0))) / aa; z = od[:, None] + h * dd; hit = ((q > 0) & (h > 1e-4) & (z > 0) & (z < Ln)).any(-1); low = (v[:, None, 2] + .004) / np.maximum(-d[..., 2], 1e-5); out[i:i + 64] = np.where(hit, 0, np.where(d[..., 2] < 0, np.clip(low / (low + .2), 0, 1), 1)).mean(1)
            return out
        for l, (k, m) in enumerate(((16, 3), (7, 2))):
            for i, V in enumerate(logs): q = S.log(V, k, m, f"end_{i % 4}"); add(l, q, M, 0, None, [sky(p) for p in q])
            q = [p for y in (-1.1, 1.1) for p in S.bearer(y, 10 if not l else 5)]; add(l, q, M, 0, None, [sky(p) for p in q])
# ---------------------------------------------------------------- start, finish and stop
import props      # noqa: E402  (height of the ground)
foot = lambda s, d: np.array([*R.xy(np.array([float(s)]), np.array([float(d)]))[0], 0]) + [0, 0, float(props.ground_z(R.xy(np.array([float(s)]), np.array([float(d)])))[0])]
def upright(P, heading, lean=(0, 0)):
    """Matrix of a thing at P whose +y looks along the heading, leaning a little."""
    c, s = np.cos(heading), np.sin(heading); a, b = lean; M = np.eye(4); M[:3, :3] = np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]]) @ np.array([[1, 0, b], [0, 1, -a], [-b, a, 1]]); q, r = np.linalg.qr(M[:3, :3]); M[:3, :3] = q * np.sign(np.diag(r)); M[:3, 3] = P; return M


for what, s, d in RACE.SIGNS:                                                             # turned a little towards the road
    M = upright(foot(s, d), np.interp(s, R.S, R.HEAD) + np.sign(d) * np.radians(6), rng.normal(0, .012, 2)); k = piece("sign", M, RACE.TOP, RACE.WIDTH / 2); [add(l, S.race(what, l), M, k) for l in (0, 1)]
old = things["stakes_930"]["posts"]; spans = things["tape_930"]["spans"]; old = [at(mat(p["M"])) for p in old]                                  # the tape hangs as in one of the film's
for run in RACE.TAPES:
    P = [foot(*q) for q in RACE.stakes(run)]; ks = []; Ms = [upright(p, rng.uniform(0, S.TAU), rng.normal(0, .03, 2)) for p in P]
    for M in Ms: k = piece("tape", M, 1.15, .0135); ks.append(k); isl, u = f"wood_{rng.integers(4)}", rng.uniform(0, .7); add(0, [S.stake(isl, 6, u)], M, k); add(1, [S.stake(isl, 4, u)], M, k)
    for j in range(len(P) - 1):
        q = spans[(j + (run[2] > 0) * 3) % len(spans)]; a, b = old[(j + (run[2] > 0) * 3) % len(spans)], old[(j + (run[2] > 0) * 3) % len(spans) + 1]; V = np.array(q["V"], float).reshape(-1, 3); c, e = (b - a)[:2], (P[j + 1] - P[j])[:2]; u = (V[:, :2] - a[:2]) @ c / (c @ c); w = (V[:, :2] - a[:2]) @ np.array([-c[1], c[0]]) / np.linalg.norm(c)
        new = np.c_[P[j][:2] + u[:, None] * e + w[:, None] * np.array([-e[1], e[0]]) / np.linalg.norm(e), P[j][2] + u * (P[j + 1][2] - P[j][2]) + V[:, 2] - a[2] - u * (b[2] - a[2])]; al = np.array(q["along"], float) * np.linalg.norm(e) / np.linalg.norm(c); g = (P[j][2] + P[j + 1][2]) / 2; add(0, [S.tape(new, al)], np.eye(4), ks[j], g); add(1, [S.tape(new, al, 5)], np.eye(4), ks[j], g)
print(len(pieces), "pieces, farthest from their solid", f"{max(far) * 1000:.1f} mm; numbers used once:", len({p[3] for p in pieces}) == len(pieces)); assert max(far) < .02 and len({p[3] for p in pieces}) == len(pieces) and len(pieces) < 1023

# ================================================================ atlas
def pack(order):
    """Skyline packing: name -> x, y, w, h, or None when the picture is too small."""
    place, sky = {}, [(0, 0, SIZE)]                                                      # (x, y, width)
    for n in order:
        w, h = (int(-(-(q + 2 * PAD) // 4) * 4) for q in S.pixels(n)); best = None
        for i, (x, _, _) in enumerate(sky):
            if x + w > SIZE: continue
            y, j, r = 0, i, w
            while r > 0: y = max(y, sky[j][1]); r -= sky[j][2]; j += 1
            if y + h <= SIZE and (best is None or (y + h, x) < best[:2]): best = (y + h, x, y)
        if not best: return None
        _, x, y = best; place[n] = (x + PAD, y + PAD, *S.pixels(n)); new = []
        for a, b, c in sky:
            if a + c <= x or a >= x + w: new.append((a, b, c)); continue
            if a < x: new.append((a, b, x - a))
            if a + c > x + w: new.append((x + w, b, a + c - x - w))
        new.append((x, y + h, w)); sky = sorted(new)
    return place, max(y for _, y, _ in sky)


names = sorted((n for n in S.ISLANDS if n != "tape"), key=lambda n: (-S.pixels(n)[1], -S.pixels(n)[0])); luck = np.random.default_rng(1); best = None
for k in range(3000):                                                                     # highest first, then the same with a little disorder
    q = pack(names if not k else sorted(names, key=lambda n: -S.pixels(n)[1] * luck.uniform(.55, 1.0) - .25 * S.pixels(n)[0] * luck.random()))
    if q and (best is None or q[1] < best[1]): best = q
    if best and k > 400: break
assert best, "the atlas is too small"; place, used = best
base = np.zeros((SIZE, SIZE, 3)); base[:] = .2; nrm = np.zeros((SIZE, SIZE, 3)); nrm[:] = (.5, .5, 1); orm = np.zeros((SIZE, SIZE, 3)); orm[:] = (1, .6, 0); print("atlas: height used", used, "of", SIZE, f"islands fill {sum(p[2] * p[3] for p in place.values()) / SIZE ** 2:.0%}")


done = np.zeros((SIZE, SIZE), bool)


def paint(n, B, NR, O):
    x, y, w, h = place[n]; done[y - PAD:y + h + PAD, x - PAD:x + w + PAD] = True
    for im, a in ((base, B), (nrm, NR), (orm, O)): im[y - PAD:y + h + PAD, x - PAD:x + w + PAD] = np.pad(np.broadcast_to(a, (h, w, 3)), ((PAD, PAD), (PAD, PAD), (0, 0)), "edge")


def srgb(c): c = np.clip(c, 0, 1); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)


for n in place:
    w, h = S.pixels(n)
    if n + "|base" in baked:
        B, O, N, A, cover = (baked[f"{n}|{k}"].astype(float) for k in ("base", "orm", "nrm", "ao", "cover")); i = distance_transform_edt(cover < .4, return_distances=False, return_indices=True); B, O, N, A = (q[i[0], i[1]] for q in (B, O, N, A)); N = N * 2 - 1; N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-6)
        if n in ("bark",) or n.startswith("end_"): A[:] = 1
        paint(n, srgb(B), np.concatenate([N[..., :2] * .5 + .5, np.ones((h, w, 1))], -1), np.stack([A[..., 0], O[..., 1], O[..., 2]], -1))
    elif n.startswith("race_"): B, O = RACE.art(n[5:], w); paint(n, srgb(B), (.5, .5, 1), O)
    else: c, ro, me = dict(wire=((.32, .32, .31), .42, 1.0), culvert_pipe=((.125, .095, .070), .72, .3), culvert_hole=((.004, .004, .004), .9, 0), bearer=((.083, .065, .045), .8, 0))[n]; paint(n, srgb(np.array(c)), (.5, .5, 1), (1, ro, me))
i = distance_transform_edt(~done, return_distances=False, return_indices=True); base, nrm, orm = (a[i[0], i[1]] for a in (base, nrm, orm))          # free places get the colour of their neighbour, so that the small levels stay clean
for n, a, q in (("base", base, 90), ("nrm", nrm, 88), ("orm", orm, 85)): f = os.path.join(BUILD, f"props_{n}.avif"); Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype(np.uint8)).save(f, format="AVIF", quality=q, subsampling="4:4:4", speed=4); print(f"props_{n}.avif {os.path.getsize(f) / 1e6:.2f} MB")
level = {n: float(np.clip(np.log2(min(p[2:])) - 3, 3, 6)) for n, p in place.items()}      # smallest level of the pictures whose texels are at most 1/8 of the island

# ================================================================ vertices
dt = np.dtype([("p", "<u2", 4), ("n", "<i2", 2), ("t", "i1", 4), ("uv", "<u2", 2)]); vb, wh, ib, groups = [], [], [], {}; nv = 0


def tangents(p):
    """Direction of u on the surface and the sign of v, as in the bake."""
    P, F = p.surface(), p.F; a, b = P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]; c, d = p.U[F[:, 1]] - p.U[F[:, 0]], p.U[F[:, 2]] - p.U[F[:, 0]]; det = c[:, 0] * d[:, 1] - d[:, 0] * c[:, 1]; s = np.sign(det)[:, None]; T, B = (a * d[:, 1:] - b * c[:, 1:]) * s, (b * c[:, :1] - a * d[:, :1]) * s; t, q = np.zeros_like(P), np.zeros_like(P)
    for k in range(3): np.add.at(t, F[:, k], T); np.add.at(q, F[:, k], B)
    t = t - p.N * (t * p.N).sum(1, keepdims=True); bad = np.linalg.norm(t, axis=1) < 1e-12; t[bad] = np.array([S.frame(n)[0] for n in p.N[bad]]).reshape(-1, 3); return S.unit(t), np.where((np.cross(p.N, t) * q).sum(1) < 0, -1, 1)


every = [(l, *q) for l in (0, 1) for q in soup[l]]; cut = np.cumsum([0] + [len(q[1].V) for q in every]); flat, over = ENDS.fold(np.concatenate([q[1].surface()[:, :2] for q in every])); s_all, d_all = sd(flat); there = np.where(over == 1, -s_all, np.where(over == 2, 2 * R.L - s_all, s_all)); kinds = ("opaque", "thin", "tape", "wire")
for i, (l, p, k, g, vis) in enumerate(every):
    P = p.surface(); s, d = s_all[cut[i]:cut[i + 1]], d_all[cut[i]:cut[i + 1]]; node = int(there[cut[i]:cut[i + 1]].mean() // NODE); kind = p.island if p.island in ("tape", "wire") else "thin" if (p.R != 0).any() else "opaque"; T, sign = tangents(p); a = np.zeros(len(P), dt); W = np.zeros((len(P), 4), np.int16)
    if kind == "tape": T = p.S; a["uv"] = np.round(np.clip(p.U, 0, 1) * 65535)
    else: x, y, w, h = place[p.island]; a["uv"][:, 0] = np.round((x + p.U[:, 0] * w) / SIZE * 65535); a["uv"][:, 1] = np.round((y + (1 - p.U[:, 1]) * h) / SIZE * 65535); W[:, 3] = round(level[p.island] * 100)
    a["n"] = snorm(oct_encode(p.N), 16); a["t"][:, :2] = snorm(oct_encode(T), 8); a["t"][:, 2] = sign * 127; a["t"][:, 3] = np.sign(p.R) * np.clip(np.round(np.abs(p.R) * 2000), 0, 127)
    q = p.W if k else np.ones(len(P)) if vis is None else vis; a["p"][:, 3] = k << 6 | np.round(np.clip(q, 0, 1) * 63).astype(int); W[:, 0], W[:, 1], W[:, 2] = np.round(s * 20), np.round(d * 200), np.round(np.clip(P[:, 2] - g, 0, 300) * 100); groups.setdefault((node, kind, l), []).append((p.V, P, a, W, p.F))
nodes = []; first = 0
for node in sorted({k[0] for k in groups}):
    P = np.concatenate([np.concatenate([v, q]) for (n, _, _), e in groups.items() if n == node for v, q, *_ in e]); lo = P.min(0) - .01; size = P.max(0) + .01 - lo; draws = []
    for kind in kinds:
        for l in (0, 1):
            e = groups.get((node, kind, l)); start = first
            if not e: continue
            for V, _, a, W, F in e: a["p"][:, :3] = np.round((V - lo) / size * 65535); vb.append(a); wh.append(W); ib.append(F.reshape(-1).astype(np.uint32) + nv); nv += len(a); first += F.size
            draws.append(dict(kind=kind, lod=l, first=start, count=first - start))
    nodes.append(dict(name=f"s{int(node * NODE):04d}", parent=None, lo=lo.round(5).tolist(), size=size.round(5).tolist(), draws=draws))
tri = [sum(d["count"] for n in nodes for d in n["draws"] if d["lod"] == l) // 3 for l in (0, 1)]
meta = dict(nodes=nodes, atlas=SIZE, lodDistance=60, wireDistance=45, pieceTypes=tm["solidTypes"], islands=place, triangles=tri,
            note="vb as in the sets of the car (bytes 0-7 place in the box of the node, 8-11 normal, 12-15 tangent, 16-19 uv), with these uses of the free fields: "
                 "bytes 6-7 (u16) = piece << 6 | q; piece 0 = stands firm, q / 63 = sky visibility; piece > 0 = row piece - 1 of `pieces`, q / 63 = how much the vertex follows the next piece instead (wires and tape between two posts). "
                 "Byte 15 (i8) = r: 0 = plain surface; r > 0: the vertex lies on the axis of a round stick of radius r / 2 mm, surface = place + normal * radius; r < 0: middle line of a ribbon, surface = place + tangent * radius (its edge direction is stored as tangent). "
                 "wh i16 [verts, 4]: s * 20, d * 200, height above the ground * 100, smallest clean level of the pictures * 100. pieces f32 [n, 12]: foot x y z, index in `solids` of track.pack, type, half width, upper end x y z from the foot, direction of the width x y z. "
                 "draws: kind opaque | thin (round sticks) | tape (two-sided, no picture: uv = metres along / 1.4, across 0..1; red where fract(5 along + 9 across) > .5) | wire (thinner than a pixel beyond 5 m, not drawn beyond wireDistance); lod 1 beyond lodDistance. props_orm: R = ambient occlusion (not clear coat), G = roughness, B = metalness.")
publish("props.pack", meta, dict(vb=np.concatenate(vb).view(np.uint8).reshape(-1, 20), wh=np.concatenate(wh), ib=np.concatenate(ib), pieces=np.array(pieces, np.float32)), dict(vb="vertex", wh="vertex", ib="index", pieces="vertex"))
print(len(nodes), "nodes,", nv, "vertices, triangles LOD 0 / 1:", tri, "largest box", np.max([n["size"] for n in nodes], 0).round(1)); c = {}
for l in (0, 1):
    for p, *_ in soup[l]: c.setdefault(p.island.split("_")[0], [0, 0])[l] += len(p.F)
print({k: tuple(v) for k, v in c.items()})
