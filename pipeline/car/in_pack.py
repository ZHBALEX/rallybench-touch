"""Reduced meshes and the .pack files of the inside of the car. Runs outside Blender after in_atlas.py; the pictures are made by in_tex.py.
  geo: BUILD_DIR/car_in/red_<set>.npz, the reduced mesh (all points are points of the original); clean: only its last step
  pack: public/assets/car/<set>.pack: near version, far version (lod 1), poses, meta (with the scales that in_tex.py found, and the hull of in_hull.py)
  texels: BUILD_DIR/car_in/texels_<set>.npz for in_tex.py
Usage: python in_pack.py [sets=cabin,driver,wheel] [what=geo,pack,texels]"""
import in_lib as I, numpy as np, json, os, subprocess, math, sys
from in_lib import OUT, PUB, SETS, log
import pack as PK
from in_see import WHEEL_C, TILT, NECK, spin

HERO = dict(cabin=dict(body=185e3), driver=dict(hands=35e3, cloth=60e3, body=40e3, head=25e3, lead=3e3), wheel=dict(body=25e3))       # triangles in sight of the film camera with the head turned up to 40 degrees, per group of nodes (what is not named counts as body); about one per 2 or 3 pixels at 1080p
FAR = dict(cabin=36e3, driver=19e3, wheel=4.5e3); CRUMB = dict(cabin=.1, driver=.03, wheel=.008); SIZE = dict(cabin=4096, driver=4096, wheel=2048)
PIXEL = .35                                                                                   # how far a reduced surface may be off, in pixels of the film camera at 2560 px width
MORPHS = ("cloth", "gloves"); KIND = {"CAB_InstrumentGlass": "glass", "CAB_Water": "glass", "DRV_visor": "visor"}


def oct_decode(e): x, y = e[..., 0], e[..., 1]; z = 1 - np.abs(x) - np.abs(y); t = np.maximum(-z, 0); n = np.stack([x - np.where(x >= 0, t, -t), y - np.where(y >= 0, t, -t), z], -1); return n / np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9)


def corners(s):
    """Corner list of the visible triangles, turned the right way round."""
    d = np.load(f"{OUT}/src_{s}.npz"); q = json.load(open(f"{OUT}/src_{s}.json")); z = np.load(f"{OUT}/atlas_{s}.npz"); v = np.load(f"{OUT}/see_{s}.npz"); F = np.flatnonzero(z["chart"] >= 0); f = z["flip"][F]; T = d["T"][F].copy(); N = d["N"][F].copy(); T[f] = T[f][:, ::-1]; N[f] = -N[f][:, ::-1]
    return d, q, F, T, N, z["uv"][F], z["chart"][F], v["need"][F], v["flag"][F]


def tolerance(need, fl): n = np.where(fl & 1 > 0, need, np.where(fl & 2 > 0, np.minimum(need, 1400), np.where(fl & 4 > 0, np.minimum(need, 900), np.minimum(need, 260)))); return PIXEL / np.maximum(n, 120)


def node_frames():
    c, s = math.cos(TILT), math.sin(TILT); W = [[1, 0, 0], [0, s, c], [0, -c, s]]; E = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]                     # columns x, up, axis towards the driver (each list = one column)
    return W, E


def smooth_normals(P, T): n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); o = np.zeros_like(P, "f8"); [np.add.at(o, T[:, k], n) for k in range(3)]; return o / np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-20)


def geo(s):
    d, q, F, T, N, uv, ch, need, fl = corners(s); P = d["P"]; ob = d["OBJ"][F]; mat = d["MAT"][F]; objs = q["objects"]; nodes = np.array([o["node"] for o in objs]); mats = [m or "none" for m in q["materials"]]; names = np.array([o["name"] for o in objs])
    kinds = ["opaque"] + ["glass", "visor", "screen", "led"]; mk = np.array([KIND.get(m, "opaque") for m in mats])[mat]; on = names[ob]; mk = np.where((s == "wheel") & (on == "DispGlass"), "screen", mk); mk = np.where((s == "wheel") & np.char.startswith(on, "Led"), "led", mk)
    # points: one per (position, uv, normal, object, kind)
    kid = np.searchsorted(sorted(set(mk)), mk); W = I.weld(P); key = np.zeros((len(F) * 3, 6), "i8"); key[:, 0] = W[T].ravel(); key[:, 1:3] = np.round(uv.reshape(-1, 2) * 262144); n8 = np.round(N.reshape(-1, 3) / 32767 * 200).astype("i8"); key[:, 3] = (n8[:, 0] + 300) * 1000000 + (n8[:, 1] + 300) * 1000 + n8[:, 2] + 300; key[:, 4] = np.repeat(ob, 3); key[:, 5] = np.repeat(kid, 3)
    h = np.zeros(len(key), "u8"); [h.__setitem__(slice(None), (h ^ key[:, k].astype("u8")) * np.uint64(0x9E3779B97F4A7C15 | 1) + np.uint64(k + 1)) for k in range(6)]; h ^= h >> np.uint64(29); _, first, inv = np.unique(h, return_index=True, return_inverse=True); idx = inv.reshape(-1, 3).astype("u4"); src = T.ravel()[first]; vp = P[src]; vn = N.reshape(-1, 3)[first] / 32767.0; vuv = uv.reshape(-1, 2)[first]; vo = np.repeat(ob, 3)[first]; log(s, len(F), "triangles", len(first), "points")
    tol = np.full(len(first), 1e9, "f4"); tt = tolerance(need, fl); [np.minimum.at(tol, idx[:, k], tt) for k in range(3)]
    # what else must stay right while triangles disappear: normals, place in the atlas, the extreme steering poses
    dens = np.load(f"{OUT}/atlas_{s}.npz")["dens"]; vc = np.repeat(ch, 3)[first]; A = [vn, vuv * SIZE[s] / np.maximum(dens[vc], 1)[:, None]]; w = [6e-4] * 3 + [.35] * 2
    if "M" in d.files:
        Mi, ang = d["M_i"], q["angles"]; at = np.full(len(P), -1, "i8"); at[Mi] = np.arange(len(Mi)); m = at[src]
        for a in (-110, -60, 60, 110): D = np.zeros((len(src), 3), "f4"); D[m >= 0] = d["M"][ang.index(a)][m[m >= 0]] - vp[m >= 0]; A.append(D); w += [.7] * 3
    A = np.concatenate(A, 1).astype("f4"); o = np.lexsort((kid, ob)); g = ob[o].astype("i8") * 8 + kid[o]; st = np.flatnonzero(np.r_[True, g[1:] != g[:-1]]); en = np.r_[st[1:], len(o)]; dr = f"{OUT}/red_{s}"; os.makedirs(dr, exist_ok=True); lv = [float(x) for x in np.geomspace(PIXEL / 120, PIXEL / 6000, 9)]
    vp.astype("f4").tofile(dr + "/v.f32"); A.tofile(dr + "/a.f32"); tol.astype("f4").tofile(dr + "/t.f32"); idx[o].tofile(dr + "/i.u32"); json.dump(dict(attrs=A.shape[1], weights=w, levels=lv, groups=[dict(first=int(a) * 3, count=int(b - a) * 3, name=str(names[ob[o[a]]])) for a, b in zip(st, en)]), open(dr + "/job.json", "w"))
    # tolerance factor per group of nodes until the triangles of the film frame fit the budget; drops and small glass keep a fine one
    H = HERO[s]; gn = list(H); vg = np.array([gn.index(x) if x in gn else gn.index("body") for x in nodes])[vo]; vk = np.zeros(len(first), "i4"); vk[idx.ravel()] = np.repeat(kid, 3); plain = np.array(sorted(set(mk))) == "opaque"; plain = plain[vk]; vf = np.zeros(len(first), "u1"); [np.bitwise_or.at(vf, idx[:, k], fl) for k in range(3)]; two = lambda t: vf[t[:, 0]] & vf[t[:, 1]] | vf[t[:, 1]] & vf[t[:, 2]] | vf[t[:, 0]] & vf[t[:, 2]]; fs = np.full(len(gn), .8); past = [[] for _ in gn]
    for it in range(7):
        f = np.where(plain, fs[vg], .3); (tol * f).astype("f4").tofile(dr + "/t.f32"); json.dump(dict(json.load(open(dr + "/job.json")), levels=[float(x) for x in np.geomspace(PIXEL / 120 * fs.max(), PIXEL / 6000 * min(.3, fs.min()), 12)]), open(dr + "/job.json", "w"))
        r = subprocess.run(["node", os.path.join(I.HERE, "in_reduce.mjs"), dr, "1"], check=True, capture_output=True, text=True).stdout.strip(); ri = np.fromfile(dr + "/o.u32", "u4").reshape(-1, 3); h = (two(ri) & 3 > 0) & plain[ri[:, 0]]; n = np.bincount(vg[ri[:, 0]][h], minlength=len(gn)); log("  factors", dict(zip(gn, np.round(fs, 2))), r, "in sight", dict(zip(gn, n.tolist()))); ok, moved = True, False
        for j, x in enumerate(gn):
            past[j].append((math.log(fs[j]), math.log(max(n[j], 1)))); want = math.log(H[x] * .975)
            if abs(math.log(max(n[j], 1)) - want) < .035: continue
            ok = False; p = past[j]; sl = -.75 if len(p) < 2 or abs(p[-1][0] - p[-2][0]) < 1e-3 else min(-.3, max(-1.5, (p[-1][1] - p[-2][1]) / (p[-1][0] - p[-2][0]))); new = min(12, max(.35, math.exp(p[-1][0] + (want - p[-1][1]) / sl))); moved = moved or abs(math.log(new / fs[j])) > .01; fs[j] = new
        if ok or not moved: break
    f0 = float(fs.max()); G = json.load(open(dr + "/o.json"))["groups"]; ro = np.empty(len(ri), "i4"); rk_ = np.empty(len(ri), "i4")
    for (a, n), b in zip(G, st): ro[a // 3:(a + n) // 3] = ob[o[b]]; rk_[a // 3:(a + n) // 3] = kid[o[b]]
    # flags of the reduced triangles: from the points (visible from the film frame / turned head / outside)
    rf = two(ri)
    kn = sorted(set(mk)); vm = np.zeros(len(first), "i4"); vm[idx.ravel()] = np.repeat(mat, 3); np.savez(f"{OUT}/red_{s}.npz", tri=ri, obj=ro, kind=np.array(kn)[rk_], flag=rf, vp=vp, vn=vn, uv=vuv, src=src, vobj=vo, tol=tol, mat=vm[ri[:, 0]], attr=A[:, :5], factor=f0); log(s, "reduced to", len(ri), "factor %.3f" % f0)


def clean(s, rays=1500000):
    """Folds lie only fractions of a millimetre under the visible cloth: after the reduction pieces of them can come through. Rays from the driver's eyes, in several steering poses, compare the reduced mesh with the original:
    a triangle that mostly shows another place of the atlas than the original does there is taken out."""
    from in_see import EYE, cam
    d, q, F, T, N, uv, ch, need, fl = corners(s); r = dict(np.load(f"{OUT}/red_{s}.npz")); S = SIZE[s]; CM = cam(); rng = np.random.default_rng(11); gl = np.isin(np.array(q["materials"])[d["MAT"][F]], ("CAB_InstrumentGlass", "CAB_Water")); T, uv = T[~gl], uv[~gl]; poses = [None] + (list(range(1, len(q["angles"]), 2)) if "M" in d.files else [])

    def first(P, T, o, dd):
        b = I.Bvh(P, T); g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); hit = np.full(len(dd), -1); w = np.zeros((len(dd), 2), "f4"); k = np.arange(len(dd)); t0 = np.full(len(dd), 1e-4)
        for _ in range(6):
            t, wh, tr, uvw = I.closest([b], o[k] + dd[k] * t0[k, None], dd[k], 1e-5, 30); h = wh >= 0; k, t, tr, uvw = k[h], t[h], tr[h], uvw[h]; f = (g[tr] * dd[k]).sum(1) < 0; hit[k[f]] = tr[f]; w[k[f]] = uvw[f]; t0[k] += t + 1e-5; k = k[~f]
            if not len(k): break
        return hit, np.stack([1 - w.sum(1), w[:, 0], w[:, 1]], 1)
    for rnd in range(3):
        op = np.flatnonzero(r["kind"] != "glass"); seen, bad = np.zeros(len(op)), np.zeros(len(op))
        for a in poses:
            P = d["P"].copy()
            if a is not None: P[d["M_i"]] = d["M"][a]
            n = rays; X, Y = (rng.random(n) * 2 - 1) * CM[2], (rng.random(n) * 2 - 1) * CM[3]; ya = CM[0] + np.radians(rng.uniform(-13, 13, n) * (rng.random(n) < .5)); pi = CM[1]; f = np.stack([np.sin(ya) * np.cos(pi), np.cos(ya) * np.cos(pi), np.full(n, np.sin(pi))], 1); rt = np.stack([np.cos(ya), -np.sin(ya), 0 * ya], 1); dd = f + X[:, None] * rt + Y[:, None] * np.cross(rt, f); dd /= np.linalg.norm(dd, axis=1, keepdims=True); o = EYE + rng.uniform(-1, 1, (n, 3)) * .03
            h0, w0 = first(P, T, o, dd); h1, w1 = first(P[r["src"]], r["tri"][op], o, dd); k = (h0 >= 0) & (h1 >= 0); u0 = (uv[h0[k]] * w0[k][..., None]).sum(1); u1 = (r["uv"][r["tri"][op][h1[k]]] * w1[k][..., None]).sum(1); off = np.abs(u0 - u1).max(1) * S > 40; seen += np.bincount(h1[k], minlength=len(op)); bad += np.bincount(h1[k][off], minlength=len(op))
        out = (seen >= 3) & (bad > .6 * seen); m = np.ones(len(r["tri"]), bool); m[op[out]] = False; log(s, "round", rnd, "rays that show another place than the original: %.3f %%" % (100 * bad.sum() / seen.sum()), "triangles taken out", int(out.sum()))
        for k_ in ("tri", "obj", "kind", "flag", "mat"): r[k_] = r[k_][m]
        if out.sum() < 20: break
    np.savez(f"{OUT}/red_{s}.npz", **r)


def sight(s, rays=4000000, rounds=6):
    """The cockpit picture draws only the triangles with flag 1 or 2. After the reduction a triangle covers more than its three points tell: whatever a ray from the driver's eyes meets (every steering pose, head moved 6 cm, view turned
    up to 40 degrees, 21:9 and wider) gets flag 2, and so do its neighbours."""
    from in_see import EYE, cam
    d = np.load(f"{OUT}/src_{s}.npz"); r = dict(np.load(f"{OUT}/red_{s}.npz")); CM = cam(); rng = np.random.default_rng(5); op = np.flatnonzero(r["kind"] != "glass"); T = r["tri"][op]; hit = np.zeros(len(T), bool); poses = [None] + (list(range(0, 23, 2)) if "M" in d.files else [None] * (rounds - 1))
    for a in poses:
        P = d["P"].copy()
        if a is not None: P[d["M_i"]] = d["M"][a]
        P = P[r["src"]]; n = rays; X, Y = (rng.random(n) * 2 - 1) * CM[2] * 1.35, (rng.random(n) * 2 - 1) * CM[3] * 1.05; far_ = rng.random(n) < .35; ya = CM[0] + np.radians(np.where(far_, rng.uniform(-40, 40, n), rng.uniform(-14, 14, n))); pi = CM[1] + np.radians(np.where(far_, rng.uniform(-15, 15, n), rng.uniform(-3, 3, n)))
        f = np.stack([np.sin(ya) * np.cos(pi), np.cos(ya) * np.cos(pi), np.sin(pi)], 1); rt = np.stack([np.cos(ya), -np.sin(ya), 0 * ya], 1); dd = f + X[:, None] * rt + Y[:, None] * np.cross(rt, f); dd /= np.linalg.norm(dd, axis=1, keepdims=True); o = EYE + rng.uniform(-1, 1, (n, 3)) * .06 * rng.random((n, 1))
        b = I.Bvh(P, T); g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); k = np.arange(n); t0 = np.full(n, 1e-4)
        for _ in range(6):
            t, wh, tr, uvw = I.closest([b], o[k] + dd[k] * t0[k, None], dd[k], 1e-5, 30); h = wh >= 0; k, t, tr = k[h], t[h], tr[h]; f_ = (g[tr] * dd[k]).sum(1) < 0; hit[tr[f_]] = True; t0[k] += t + 1e-5; k = k[~f_]
            if not len(k): break
    W = I.weld(r["vp"])[T]; m = int(W.max()) + 1; e = np.sort(np.concatenate([W[:, [0, 1]], W[:, [1, 2]], W[:, [2, 0]]]), 1); key = e[:, 0].astype("i8") * m + e[:, 1]; own = np.tile(np.arange(len(T)), 3); near = np.isin(key, np.unique(key[hit[own]])); add = hit.copy(); add[own[near]] = True
    was = r["flag"][op] & 3 > 0; fl = r["flag"].copy(); fl[op[add & ~was]] |= 2; r["flag"] = fl; log(s, "triangles in sight", int(was.sum()), "->", int((fl[op] & 3 > 0).sum()), "met by rays but not flagged before:", int((hit & ~was).sum())); np.savez(f"{OUT}/red_{s}.npz", **r)


def far(s):
    """Simple version for views from outside: only what can be seen from there, on the same points."""
    import scipy.sparse as sp, scipy.sparse.csgraph as cg
    r = np.load(f"{OUT}/red_{s}.npz"); k = (r["flag"] & 8 > 0) & np.isin(r["kind"], ("opaque", "visor", "screen")); t = r["tri"][k]; o = r["obj"][k]; kd = r["kind"][k]; W = I.weld(r["vp"])[t]; n = int(W.max()) + 1; c = cg.connected_components(sp.coo_matrix((np.ones(len(W) * 2), (np.r_[W[:, 0], W[:, 1]], np.r_[W[:, 1], W[:, 2]])), (n, n)), False)[1][W[:, 0]]; m = int(c.max()) + 1; lo, hi = np.full((m, 3), 1e9), np.full((m, 3), -1e9)
    for j in range(3): np.minimum.at(lo, c, r["vp"][t[:, j]]); np.maximum.at(hi, c, r["vp"][t[:, j]])
    big = (np.linalg.norm(hi - lo, axis=1) > CRUMB[s])[c]; t, o, kd = t[big], o[big], kd[big];                        # loose crumbs are smaller than a pixel from there
    q = np.lexsort((kd, o)); t, o, kd = t[q], o[q], kd[q]; g = np.char.add(o.astype(str), kd); st = np.flatnonzero(np.r_[True, g[1:] != g[:-1]]); en = np.r_[st[1:], len(t)]; dr = f"{OUT}/red_{s}"; os.makedirs(dr, exist_ok=True); u, inv = np.unique(t, return_inverse=True); r["vp"][u].astype("f4").tofile(dr + "/v.f32"); r["attr"][u].astype("f4").tofile(dr + "/a.f32"); np.full(len(u), 1.0, "f4").tofile(dr + "/t.f32"); inv.reshape(-1, 3).astype("u4").tofile(dr + "/i.u32"); f = .0015
    while True:
        json.dump(dict(attrs=5, weights=[1.0e-3] * 3 + [.08] * 2, levels=[1.0], groups=[dict(first=int(a) * 3, count=int(b - a) * 3, name="") for a, b in zip(st, en)]), open(dr + "/job.json", "w")); subprocess.run(["node", os.path.join(I.HERE, "in_reduce.mjs"), dr, str(f)], check=True, capture_output=True); n = np.fromfile(dr + "/o.u32", "u4").size // 3
        if n <= FAR[s] or f > .02: break
        f *= 1.3
    i = u[np.fromfile(dr + "/o.u32", "u4").reshape(-1, 3)].astype("u4"); G = json.load(open(dr + "/o.json"))["groups"]; ob = np.empty(len(i), "i4"); kn = np.empty(len(i), "U8")
    for (a, n), b in zip(G, st): ob[a // 3:(a + n) // 3] = o[b]; kn[a // 3:(a + n) // 3] = kd[b]
    e = r["vp"][i]; ar = np.linalg.norm(np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0]), axis=1) / 2; oa = np.bincount(ob, ar); keep = oa[ob] > 3e-5; i, ob, kn = i[keep], ob[keep], kn[keep]; log(s, "far version", len(t), "->", len(i), "triangles, tolerance %.1f mm" % (f * 1e3)); return i, ob, kn


def tangents(P, N, uv, T, n):
    """Tangent per point (direction of growing u, along the surface) and handedness; the bitangent cross(N, T) * h points to growing v (down in the picture)."""
    e1, e2 = P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]; a, b = uv[T[:, 1]] - uv[T[:, 0]], uv[T[:, 2]] - uv[T[:, 0]]; det = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]; sg = np.sign(det)[:, None]; w = np.sqrt(np.linalg.norm(np.cross(e1, e2), axis=1))[:, None]
    tu = (e1 * b[:, 1:2] - e2 * a[:, 1:2]) * sg; tv = (e2 * a[:, 0:1] - e1 * b[:, 0:1]) * sg; tu = tu / np.maximum(np.linalg.norm(tu, axis=1, keepdims=True), 1e-20) * w; tv = tv / np.maximum(np.linalg.norm(tv, axis=1, keepdims=True), 1e-20) * w; A, B = np.zeros((n, 3)), np.zeros((n, 3))
    for k in range(3): np.add.at(A, T[:, k], tu); np.add.at(B, T[:, k], tv)
    A -= N * (A * N).sum(1, keepdims=True); l = np.linalg.norm(A, axis=1, keepdims=True); alt = np.cross(N, np.where(np.abs(N[:, 2:3]) < .9, (0, 0, 1), (1, 0, 0))); A = np.where(l > 1e-12, A / np.maximum(l, 1e-20), alt / np.maximum(np.linalg.norm(alt, axis=1, keepdims=True), 1e-20)); return A, np.where((np.cross(N, A) * B).sum(1) >= 0, 1, -1)


ORDER = dict(cabin=("body", "shifter", "handbrake", "pedal_clutch", "pedal_brake", "pedal_gas"), driver=("cloth", "gloves", "body", "head", "lead"), wheel=("body", "hands", "paddle_l", "paddle_r"))
PEDALS = {p + e: "pedal_" + n for p, q in (("ped_arm", 0), ("ped_hub", 0), ("ped_rod", 0)) for n, e in (("clutch", ""), ("brake", ".001"), ("gas", ".002"))} | {"ped_" + n: "pedal_" + n for n in ("clutch", "brake", "gas")}
def node_of(s, o): return PEDALS.get(o["name"], o["node"]) if s == "cabin" else {"hands": "gloves"}.get(o["node"], o["node"]) if s == "driver" else o["node"]      # the gloves of the driver belong to his arms, not to the steering wheel
KEEP = dict(prtScale=None, indScale=None, fillScale=None, emitScale=None)
NORMALS = "The light maps (prt, ind, fill) are baked for the smooth surface: normal of the original mesh, WITHOUT the bump of the material. The bump and the shape that was lost with the triangles are in A_nrm. Frame: N = normalize(n), T = normalize(t - N*dot(N,t)), B = cross(N,T)*handedness, n = normalize(T*x + B*y + N*z), x,y = 2*rg-1."


def frames(s):
    W, E = node_frames(); w = WHEEL_C.tolist(); W3 = np.array(W).T                                 # W: list of columns
    return {"body": ([0, 0, 0], E, None), "cloth": ([0, 0, 0], E, None), "gloves": ([0, 0, 0], E, None), "lead": ([0, 0, 0], E, None), "hands": (w, W, None), "head": (NECK.tolist(), E, None), "shifter": ([0, .155, .432], E, None), "handbrake": ([-.076, .135, .442], E, None), **{"pedal_" + n: ([x, .640, .256], E, None) for n, x in (("clutch", -.468), ("brake", -.372), ("gas", -.280))},
            "paddle_l": (w, W, None), "paddle_r": (w, W, None)}                                      # the paddles turn with the wheel like the hands; HINGE = axis on which they could be pulled


RIM = dict(held=(-38, 36), free=(((42, 82), -44), ((-78, -40), 38)))                                # degrees on the rim, 0 = to the right, 90 = up: where the shadow of the right hand lies; two pieces of the rim without spoke and mark, and how far they have to be turned to get there
def copies(s, r, objs, names, fi, fo):
    """Surfaces that come into sight only when the right hand leaves the steering wheel -> [(label, lod, triangles, objects)], new points at the end of r; and which triangles of the rim give way to them (near, far)."""
    if s == "driver":
        z = np.load(f"{OUT}/body.npz"); d = np.load(f"{OUT}/src_driver.npz"); T, uv = z["palm"], z["palm_uv"]; k, first, inv = np.unique(T, return_index=True, return_inverse=True); n = len(r["vp"]); g = smooth_normals(d["P"].astype("f8"), d["T"][d["OBJ"] == names.tolist().index("GLOVE_R")].astype("i8"))[k]
        for a, x in (("vp", d["P"][k]), ("vn", g.astype("f4")), ("uv", uv.reshape(-1, 2)[first]), ("src", k), ("vobj", np.full(len(k), names.tolist().index("GLOVE_R")))): r[a] = np.concatenate([r[a], x.astype(r[a].dtype)])
        t = (inv.reshape(-1, 3) + n).astype("u4"); o = np.full(len(t), names.tolist().index("GLOVE_R")); out = [("palm", 0, t, o), ("palm", 1, t, o)]; p = f"{OUT}/patch.npz"
        if os.path.exists(p):
            z = np.load(p); n = len(r["vp"]); q = z["tri"][:, 0]; vobj = np.empty(len(z["src"]), "i4"); vobj[z["tri"].ravel()] = np.repeat(z["obj"], 3)
            for a, x in (("vp", d["P"][z["src"]]), ("vn", z["nrm"]), ("uv", z["uv"]), ("src", z["src"]), ("vobj", vobj)): r[a] = np.concatenate([r[a], x.astype(r[a].dtype)])
            nd = np.array([node_of(s, x) for x in objs])[z["obj"]]; out += [(f"patch", 0, (z["tri"][nd == x] + n).astype("u4"), z["obj"][nd == x]) for x in sorted(set(nd))]
            nd = np.array([node_of(s, x) for x in objs])[z["flip_obj"]]; out += [("patch", 0, z["flip"][nd == x].astype("u4"), z["flip_obj"][nd == x]) for x in sorted(set(nd))]
        return out, None, None
    if s != "wheel": return [], None, None
    W = np.array(node_frames()[0]); on = np.isin(names, ("Rim", "Stitching", "Stitching.in")); out = []; vp = r["vp"].copy()
    def angle(T): c = (vp[T].mean(1) - WHEEL_C) @ W.T; return np.degrees(np.arctan2(c[:, 1], c[:, 0]))
    def held(T, O): a = angle(T); return on[O] & (a > RIM["held"][0]) & (a < RIM["held"][1])
    for (a, b), turn in RIM["free"]:
        sel = [(lod, T[k], O[k]) for lod, T, O in ((0, r["tri"], r["obj"]), (1, fi, fo)) for k in [on[O] & (angle(T) > a - 3) & (angle(T) < b + 3)]]; u = np.unique(np.concatenate([x[1].ravel() for x in sel])); n = len(r["vp"]); c_, s_ = math.cos(math.radians(turn)), math.sin(math.radians(turn)); R = W.T @ np.array([[c_, -s_, 0], [s_, c_, 0], [0, 0, 1]]) @ W
        for q, x in (("vp", (vp[u] - WHEEL_C) @ R.T + WHEEL_C), ("vn", r["vn"][u] @ R.T), ("uv", r["uv"][u]), ("src", r["src"][u]), ("vobj", r["vobj"][u])): r[q] = np.concatenate([r[q], x.astype(r[q].dtype)])
        out += [("rim_free", lod, (np.searchsorted(u, T) + n).astype("u4"), O) for lod, T, O in sel if len(T)]
    return out, held(r["tri"], r["obj"]), held(fi, fo)


def build(s):
    """Vertex and index buffers in the format of ASSETS.md -> raw pack and the frame data for the normal map."""
    r = dict(np.load(f"{OUT}/red_{s}.npz")); fi, fo, fk = far(s); src = json.load(open(f"{OUT}/src_{s}.json")); objs = src["objects"]; node = np.array([node_of(s, o) for o in objs]); names = np.array([o["name"] for o in objs]); lining = np.zeros(len(r["vp"]), bool) if s != "driver" else np.isin(r["src"], np.load(f"{OUT}/body.npz")["lining"]); long = lambda t, o: lining[t].any(1) | np.char.startswith(names[o], "GLOVE") & (np.linalg.norm(r["vp"][t] - r["vp"][np.roll(t, 1, 1)], axis=2).max(1) > .08)      # a few triangles of the glove straps run right through the hand: they would stick out when it opens; and lining under the smoothed sleeve (flat() in in_body.py)
    stay = ~long(r["tri"], r["obj"]); r.update({k: r[k][stay] for k in ("tri", "obj", "kind", "flag", "mat")}); stay = ~long(fi, fo); fi, fo, fk = fi[stay], fo[stay], fk[stay]; ri, ro, rk_, rf = r["tri"], r["obj"], r["kind"], r["flag"]; hero = (rf & 3 > 0).astype(int); d = np.load(f"{OUT}/src_{s}.npz")
    more, h0, h1 = copies(s, r, objs, names, fi, fo); T, extra, nodes = [], [], []; F = frames(s); vo = r["vobj"]; vn_ = node[vo]; none = lambda t, h: np.where(h, "rim_held", "") if h is not None else np.full(len(t), "", "U8")
    for nd in ORDER[s]:
        dr = []; L = [(ri[(node[ro] == nd)], ro[node[ro] == nd], rk_[node[ro] == nd], hero[node[ro] == nd], 0, none(ri, h0)[node[ro] == nd]), (fi[node[fo] == nd], fo[node[fo] == nd], fk[node[fo] == nd], np.zeros(int((node[fo] == nd).sum()), int), 1, none(fi, h1)[node[fo] == nd])]
        for label in sorted({x[0] for x in more if node[x[3][0]] == nd}):
            for lod in sorted({x[1] for x in more if x[0] == label}): q = [x for x in more if x[0] == label and x[1] == lod and node[x[3][0]] == nd]; t, o = np.concatenate([x[2] for x in q]), np.concatenate([x[3] for x in q]); L.append((t, o, np.full(len(t), "opaque"), np.ones(len(t), int), lod, np.full(len(t), label)))
        for t, o, k, h, lod, lab in L:
            if not len(t): continue
            sub = np.where(k == "led", names[o], k); sub = np.where(k == "glass", np.where(np.char.startswith(names[o], "drops"), "drops", "trip_glass"), sub); sub = np.where(lab != "", lab, sub)
            for kd, sb in sorted({(a, b) for a, b in zip(k.tolist(), sub.tolist())}, key=lambda x: (["opaque", "visor", "screen", "led", "glass"].index(x[0]), x[1])):
                m = (k == kd) & (sub == sb)
                for hh in ((1, 0) if kd == "opaque" and not lod else (None,)):
                    q = m & (h == hh) if hh is not None else m
                    if not q.any(): continue
                    e = dict(kind=kd, first=sum(len(x) for x in T) * 3, count=int(q.sum()) * 3, hero=int(hh if hh is not None else h[q].any()), lod=lod, name=f"{nd}_{sb}" + ("_far" if lod else "" if hh != 0 else "_rest"))
                    if kd == "led": e["index"] = int(sb[3:].split(".")[0])
                    dr.append(e); T.append(t[q]); extra.append(np.full(int(q.sum()), sb in ("palm", "patch", "rim_free")))
        nodes.append([nd, dr])
    T = np.concatenate(T); extra = np.concatenate(extra); rank = {n: i for i, n in enumerate(ORDER[s])}
    # order inside every draw: neighbours in space next to each other (cache, compression); points in order of use, node by node
    f0 = 0
    for nd, dr in nodes:
        for e in dr: a, b = e["first"] // 3, (e["first"] + e["count"]) // 3; c = r["vp"][T[a:b]].mean(1); T[a:b] = T[a:b][morton(c)]
    flat = T.ravel(); used, first = np.unique(flat, return_index=True); o = np.lexsort((first, np.char.startswith(names[vo[used]], "GLOVE_R"), np.array([rank[x] for x in vn_[used]]))); used = used[o]; new = np.full(len(r["vp"]), -1, "i8"); new[used] = np.arange(len(used)); T = new[T].astype("u4"); P, N, uv = r["vp"][used].astype("f8"), r["vn"][used].astype("f8"), r["uv"][used].astype("f8"); vnode = vn_[used]; l = np.linalg.norm(N, axis=1, keepdims=True); bad = l[:, 0] < .5; N /= np.maximum(l, 1e-9)
    if bad.any(): g = np.zeros_like(N); fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); [np.add.at(g, T[:, k], fn) for k in range(3)]; N[bad] = (g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-20))[bad]          # a point in a fold whose normals cancel: normal of its triangles
    near = np.zeros(len(T), bool); [near.__setitem__(slice(e["first"] // 3, (e["first"] + e["count"]) // 3), True) for _, dr in nodes for e in dr if not e["lod"]]; TT, H = tangents(P, N, uv, T[near], len(P))
    lost = np.setdiff1d(np.arange(len(P)), T[near])                                                        # the far version is made of points of the near one, except in the pieces that are copied
    if len(lost): assert np.isin(lost, T[~near & extra]).all(), len(lost); T2, H2 = tangents(P, N, uv, T[~near], len(P)); TT[lost], H[lost] = T2[lost], H2[lost]
    vb = np.zeros((len(P), 20), "u1"); q8 = np.round(PK.oct_encode(TT) * 127).astype("i1"); qn = np.round(PK.oct_encode(N) * 32767).astype("i2"); pos = np.zeros((len(P), 4), "u2"); mn = []; W, _ = node_frames()
    for nd, dr in nodes:
        k = vnode == nd; lo, hi = P[k].min(0), P[k].max(0); size = np.maximum(hi - lo, 1e-4); pos[k, :3] = np.round((P[k] - lo) / size * 65535); pv, ax, par = F[nd]; mn.append(dict(name=nd, parent=par, lo=[round(float(x), 6) for x in lo], size=[round(float(x), 6) for x in size], pivot=[round(float(x), 6) for x in pv], axes=[[round(float(x), 6) for x in c] for c in ax], verts=[int(np.flatnonzero(k)[0]), int(k.sum())], draws=dr))
        if nd.startswith("paddle"): mn[-1]["hinge"] = dict(point=[round(float(x), 6) for x in WHEEL_C + np.array(W).T @ np.array((-.030 if nd == "paddle_l" else .030, 0, -.0285))], axis=[round(float(x), 6) for x in W[1]], note="pulled towards the driver: a few degrees about this axis, before the turn of the wheel")
    if s == "driver":
        z = np.load(f"{OUT}/body.npz"); pos[:, 3] = z["code"][r["src"][used]]                               # which bone moves the point (in_body.py)
    uvq = np.round(np.clip(uv, 0, 1) * 65535).astype("u2"); scr = np.isin(np.arange(len(P)), np.unique(T[np.concatenate([np.arange(e["first"] // 3, (e["first"] + e["count"]) // 3) for _, dr in nodes for e in dr if e["kind"] == "screen"] or [np.zeros(0, int)])]))
    if scr.any():                                                                             # the display: 0..1 over the visible opening
        ob = next(o for o in objs if o["name"].startswith("DispGlass")); M = np.linalg.inv(np.array(ob["matrix"])); l = P[scr] @ M[:3, :3].T + M[:3, 3]; uvq[scr] = np.round(np.clip(np.stack([(l[:, 0] + .044) / .088, 1 - (l[:, 1] + .0042 + .02225) / .0445], 1), 0, 1) * 65535)
    vb[:, 0:8] = pos.view("u1").reshape(-1, 8); vb[:, 8:12] = qn.view("u1").reshape(-1, 4); vb[:, 12:14] = q8.view("u1"); vb[:, 14] = (H * 127).astype("i1").view("u1"); vb[:, 16:20] = uvq.view("u1").reshape(-1, 4)
    arr = dict(vb=vb, ib=T.astype("u4").reshape(-1)); hints = dict(vb="vertex", ib="index"); meta = dict(set=s, nodes=mn, normals=NORMALS, atlas=SIZE[s], triangles={"0": int(near.sum()), "1": int((~near).sum())})
    if s == "driver":
        k = np.isin(vnode, MORPHS); n = int(k.sum()); assert k[:n].all(); at = np.full(len(d["P"]), -1, "i8"); at[d["M_i"]] = np.arange(len(d["M_i"])); v = r["src"][used[:n]]; mv = at[v]; assert (mv >= 0).all(), "a point without pose"
        M, ang = z["rest"], src["angles"]; ob_ = np.array([node_of(s, o) in MORPHS for o in objs]); keep = ob_[d["OBJ"]] & (at[d["T"][:, 0]] >= 0); tl = at[d["T"][keep]]; n0 = smooth_normals(d["P"][d["M_i"]].astype("f8"), tl)[mv]          # the shapes may be smoother than the mesh that the normals were made for (flat() in in_body.py)
        g = np.flatnonzero(np.char.startswith(names[vo[used[:n]]], "GLOVE_R")); assert g[-1] == n - 1 and len(g) == n - g[0]; hand = np.arange(n) >= g[0]; layers = [(M[i], np.ones(n, bool)) for i in range(len(ang))]                                                                         # all points in 23 steering shapes, then the right glove in its three other shapes
        for x in z["extra"]: q = M[ang.index(0)].copy(); q[at[z["right"]]] = x; layers.append((q, hand))
        sc = max(5e-5, max(float(np.abs(q[mv] - P[:n]).max()) for q, _ in layers) / 32767); mp, mnn = [], []
        for q, w in layers:
            n1 = smooth_normals(q.astype("f8"), tl)[mv]; ax = np.cross(n0, n1); c = (n0 * n1).sum(1, keepdims=True); R = N[:n] * c + np.cross(ax, N[:n]) + ax * ((ax * N[:n]).sum(1, keepdims=True) / np.maximum(1 + c, 1e-3)); mnn.append((np.round(PK.oct_encode(R / np.maximum(np.linalg.norm(R, axis=1, keepdims=True), 1e-12)) * 31.75) * 4).astype("i1")[w])          # steps of 4: a third of the download, not visible under the normal map
            mp.append(np.concatenate([np.round((q[mv] - P[:n]) / sc), np.zeros((n, 1))], 1).astype("i2")[w])
        arr["morph_pos"] = np.concatenate(mp); arr["morph_nrm"] = np.concatenate(mnn); hints["morph_pos"] = "vertex"; meta["morph"] = dict(nodes=list(MORPHS), angles=ang, scale=sc, first=0, count=n, grip=dict(first=int(g[0]), count=len(g), shapes=["open", "lever", "handbrake"]), note="arrays are flat: [angle * count + vertex], behind them [angles * count + shape * grip.count + vertex - grip.first]; shapes are in the pose of the straight wheel, the bones come after them; turn the rest tangent like the normal"); log("morph", n, "points", len(ang), "angles, right glove", len(g), "points, scale %.2e m" % sc)
        meta["visor"] = VISOR; meta["body"] = json.load(open(f"{OUT}/body.json")); meta["bones"] = "bytes 6-7 of a vertex (unorm16): chain * 8192 + place on it * 1024 (0 = not moved by a bone); place 2.3 = 70 % bone 2, 30 % bone 3. Chains: 1 right arm, 2 left arm, 3 right leg, 4 left leg, 5 neck (src/render/body.ts)"
    if s == "wheel":
        ob = next(o for o in objs if o["name"].startswith("DispGlass")); M = np.array(ob["matrix"]); c = M[:3, :3] @ np.array((0, -.0042, .0010)) + M[:3, 3]; meta["screen"] = dict(center=c.round(6).tolist(), right=M[:3, 0].round(6).tolist(), up=M[:3, 1].round(6).tolist(), size=[.088, .0445], film=FILM_SCREEN); meta["leds"] = LEDS
    if s == "cabin":
        h = f"{OUT}/hull.npz"
        if os.path.exists(h): z = np.load(h); arr["occ_vb"] = z["v"].astype("f4"); arr["occ_ib"] = z["i"].reshape(-1).astype("u4" if len(z["v"]) > 65535 else "u2")
    np.savez(f"{OUT}/frame_{s}.npz", tri=T[near & ~extra], uv=uv.astype("f4"), nrm=qn, tan=q8, hand=H.astype("i1"), screen=scr); sc = f"{OUT}/scales_{s}.json"
    if os.path.exists(sc): meta.update(json.load(open(sc)))
    raw = f"{OUT}/{s}.raw.pack"; PK.write_pack(raw, meta, arr, hints); tmp = f"{PUB}/.{s}.tmp"; os.makedirs(PUB, exist_ok=True); print(subprocess.run(["node", os.path.join(I.GAME, "pipeline", "lib", "squeeze.mjs"), raw, tmp], check=True, capture_output=True, text=True, cwd=I.GAME).stdout.strip()); os.replace(tmp, f"{PUB}/{s}.pack"); os.remove(raw)
    log(s, len(P), "points", meta["triangles"], [(n["name"], len(n["draws"])) for n in mn])


FILM_SCREEN = dict(note="what the film's display shows; x, y in metres from the middle of the display's frame, the opening is .088 x .0445 centred at y = -.0042; size = height of the letters", gear=dict(text="5", x=-.0225, y=-.0045, size=.043), rows=[dict(label="H2O", value="89", unit="°C", y=.0085), dict(label="OIL", value="103", unit="°C", y=-.0125)], label=dict(x=.001, dy=.0036, size=.005), value=dict(right=.0405, dy=-.0055, size=.0128), unit=dict(right=.04, dy=.0036, size=.005), bar=dict(x=.0205, dy=.0036, w=.042, h=.006), white=[.8, .9, 1.0], whiteStrength=1.3, dim=[.35, .48, .6], dimStrength=.35, black=[.004, .005, .007])
LEDS = dict(count=10, rpm="lit when rpm > 5200 + 260 * index", colors=[[.02, 1.0, .06]] * 5 + [[1.0, .32, .01]] * 3 + [[1.0, .015, .005]] * 2, strength=[1.6] * 5 + [1.8] * 3 + [2.2] * 2, off=[.03, .03, .03])


VISOR = dict(note="iridium mirror: OPAQUE metal. The atlas holds its colour seen straight on (with dust and scratches, roughness in orm.g .012 - .3); times ramp(facing) / ramp(0), facing = 1 - pow(dot(n, v), .84)", metal=1, ramp=[[0, [.27, .285, .31]], [.45, [.30, .33, .40]], [.78, [.40, .40, .54]], [1, [.62, .60, .66]]])


def morton(c):
    c = c - c.min(0); q = (c / max(c.max(), 1e-9) * 1023).astype("u8"); o = np.zeros(len(c), "u8")
    for b in range(10): o |= ((q[:, 0] >> np.uint64(b)) & np.uint64(1)) << np.uint64(3 * b) | ((q[:, 1] >> np.uint64(b)) & np.uint64(1)) << np.uint64(3 * b + 1) | ((q[:, 2] >> np.uint64(b)) & np.uint64(1)) << np.uint64(3 * b + 2)
    return np.argsort(o, kind="stable")


def texels(s):
    """Which triangle covers which texel: for the step that turns the baked world normals into the frame of the reduced mesh (in_tex.py)."""
    z = np.load(f"{OUT}/frame_{s}.npz"); S = SIZE[s]; t = z["tri"]; t = t[~z["screen"][t].any(1)]; i, w = I.raster(z["uv"][t] * S, S, widen=1.5); np.savez_compressed(f"{OUT}/texels_{s}.npz", id=i, tri=t.astype("u4"), uv=z["uv"], nrm=z["nrm"], tan=z["tan"], hand=z["hand"]); log(s, "texels covered %.1f %%" % (100 * (i > 0).mean()))


def charts(s):
    """For the light pictures (half the size of the atlas): number of the chart per texel, 0 = none, and the texels of the parts that turn with the head (in_tex.py gives them light that was baked without the seat)."""
    d = np.load(f"{OUT}/src_{s}.npz"); o = json.load(open(f"{OUT}/src_{s}.json"))["objects"]; z = np.load(f"{OUT}/atlas_{s}.npz"); F = np.flatnonzero(z["chart"] >= 0); n = SIZE[s] // 2; i, w = I.raster(z["uv"][F].astype("f4") * n, n, widen=1.0); c = np.where(i > 0, z["chart"][F][np.maximum(i.astype("i8") - 1, 0)] + 1, 0)
    hd = np.array([x["node"] == "head" for x in o])[d["OBJ"][F]]; np.savez_compressed(f"{OUT}/charts_{s}.npz", chart=c.astype("u2"), head=(i > 0) & hd[np.maximum(i.astype("i8") - 1, 0)]); log(s, "charts", int(c.max()), "texels covered %.1f %%" % (100 * (i > 0).mean()))


def check(sets):
    """Rays from the eyes of the driver's camera: does the first thing they meet turn its front to the eye? (The game draws front faces only.)"""
    from in_see import EYE, cam
    P, T, O, n, nm = [], [], [], 0, []
    for s in sets: r = np.load(f"{OUT}/red_{s}.npz"); k = r["kind"] != "glass"; P.append(r["vp"]); T.append(r["tri"][k] + n); O.append(r["obj"][k] + len(nm)); n += len(r["vp"]); nm += [s + "/" + o["name"] for o in json.load(open(f"{OUT}/src_{s}.json"))["objects"]]
    P, T, O = np.concatenate(P), np.concatenate(T), np.concatenate(O); b = I.Bvh(P, T); g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); CM = cam(); rng = np.random.default_rng(3)
    for label, turn, move in (("film frame", 0, 0), ("head moved 15 cm", 0, .15), ("turned 40 deg", 40, .1), ("turned 60 deg", 60, .1)):
        n = 400000; X, Y = (rng.random(n) * 2 - 1) * CM[2], (rng.random(n) * 2 - 1) * CM[3]; ya, pi = CM[0] + np.radians(rng.uniform(-turn, turn, n)), CM[1] + np.radians(rng.uniform(-1, 1, n) * min(turn, 25)); f = np.stack([np.sin(ya) * np.cos(pi), np.cos(ya) * np.cos(pi), np.sin(pi)], 1); rt = np.stack([np.cos(ya), -np.sin(ya), 0 * ya], 1); d = f + X[:, None] * rt + Y[:, None] * np.cross(rt, f); d /= np.linalg.norm(d, axis=1, keepdims=True); o = EYE + rng.uniform(-1, 1, (n, 3)) * move
        t, w, tr, _ = I.closest([b], o, d, 1e-4, 30); h = w >= 0; bad = h & ((g[tr] * d).sum(1) > 0); c = np.bincount(O[tr[bad]], minlength=len(nm)); top = np.argsort(-c)[:12]; log("%s: %.3f %% of the picture shows a back face" % (label, 100 * bad.sum() / h.sum()), [(nm[i], int(c[i])) for i in top if c[i]])


if __name__ == "__main__":
    a = I.args(); what = a.get("what", "geo,pack,texels").split(",")
    for s in a.get("sets", ",".join(SETS)).split(","):
        if "geo" in what: geo(s)
        if "geo" in what or "clean" in what: clean(s)
        if "geo" in what or "clean" in what or "sight" in what: sight(s)
        if "pack" in what: build(s)
        if "texels" in what: texels(s)
        if "texels" in what or "charts" in what: charts(s)
    if "check" in what: check(SETS)
