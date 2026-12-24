"""Thin sheets that can be seen from both sides (cuffs, collars, open shells, the lip of the seat) get a second layer: the game draws front sides only, and both sides need their own light.
The back side becomes an object of its own ("<name>.in") with the same material, turned round, 0.2 mm behind the front. Runs once between two runs of in_see.py: the first finds the triangles that are seen from both sides, the second
decides about the new layer like about everything else. Can be repeated: older layers are taken off first. Changes BUILD_DIR/car_in/src_<set>.npz and .json (new array TURN: 1 = corner order reversed against the film). Usage: python in_double.py [sets=...]"""
import json, os, numpy as np
import in_lib as I
from in_lib import OUT, SETS, log

GAP = 2e-4; VOTES = .25; NEVER = ("CAB_InstrumentGlass", "CAB_Water", "DRV_visor")


def out(P, T):
    """Direction to the drawn side at every point."""
    p = P[T]; g = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); n = np.zeros((len(P), 3)); [np.add.at(n, T[:, k], g) for k in range(3)]; return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-20)


def strip(d, q):
    """Source without second layers."""
    k = [i for i, o in enumerate(q["objects"]) if o.get("back")]
    if not k: return d, q
    o = q["objects"][k[0]]; nf, nv, points, r = o["first"], o["vfirst"], len(d["P"]), {}
    for n, a in d.items(): r[n] = a if n in ("M", "M_i") or n.startswith("follow_") else a[:nv] if len(a) == points else a[:nf]
    if "M_i" in d: m = d["M_i"] < nv; r["M_i"], r["M"] = d["M_i"][m], d["M"][:, m]
    return {n: a for n, a in r.items() if not n.endswith(".in")}, dict(q, objects=q["objects"][:k[0]])


for s in I.args().get("sets", ",".join(SETS)).split(","):
    d = dict(np.load(f"{OUT}/src_{s}.npz")); q = json.load(open(f"{OUT}/src_{s}.json")); d, q = strip(d, q); nf, nv = len(d["T"]), len(d["P"]); v = np.load(f"{OUT}/see_{s}.npz"); store = f"{OUT}/both_{s}.npz"
    if len(v["flag"]) == nf: np.savez(store, votes=np.where(v["flip"], v["side"][:, 0], v["side"][:, 1]), flip=v["flip"], keep=v["keep"])                  # votes for the side that would not be drawn
    b = np.load(store); T, ob = d["T"], d["OBJ"]; no = np.isin(np.array([m or "" for m in q["materials"]])[d["MAT"]], NEVER); led = np.array([o["name"].startswith(("Led", "LED", "Disp")) for o in q["objects"]])[ob]; pick = b["keep"] & (b["votes"] >= VOTES) & ~no & ~led; W = I.weld(d["P"])[T]
    for _ in range(2): near = np.zeros(int(W.max()) + 1, "i4"); [near.__setitem__(W[pick][:, k], ob[pick].astype("i4") + 1) for k in range(3)]; pick |= (near[W] == ob[:, None].astype("i4") + 1).any(1) & b["keep"] & ~no & ~led
    P = d["P"]
    for _ in range(3):                                                                        # sheets that have both sides already (points shared by front and back) have no direction "behind": leave them
        tf = T[pick].copy(); g = b["flip"][pick]; tf[g] = tf[g][:, ::-1]; pn = out(P, tf); e = P[tf]; fn = np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-20); ok = np.einsum("ijk,ik->ij", pn[tf], fn).min(1) > .3
        if ok.all(): break
        pick[np.flatnonzero(pick)[~ok]] = False
    poses = []
    if "M_i" in d:
        for a in range(len(d["M"])): r = P.copy(); r[d["M_i"]] = d["M"][a]; poses.append(out(r, tf))                         # the way behind the surface turns with the sleeve
    d["TURN"] = np.zeros(nf, "u1"); add = {k: [] for k in d}; objs = q["objects"]; of, ov = nf, nv; new = []
    for i in np.unique(ob[pick]):
        f = np.flatnonzero(pick & (ob == i)); u, inv = np.unique(T[f], return_inverse=True); o = objs[i]; t = (inv.reshape(-1, 3)[:, ::-1] + ov).astype("u4"); p = P[u] - (GAP * pn[u]).astype("f4"); turned = b["flip"][f]
        # corners in reverse order; a triangle that is turned over anyway keeps the order of the source for its back side
        t[turned] = t[turned][:, ::-1]; cor = lambda a, sg=1: np.where(turned.reshape(-1, *[1] * (a.ndim - 1)), a[f], sg * a[f][:, ::-1])
        add["P"].append(p); add["T"].append(t); add["N"].append(cor(d["N"], -1).astype("i2")); add["UV"].append(cor(d["UV"])); add["MAT"].append(d["MAT"][f]); add["OBJ"].append(np.full(len(f), len(objs) + len(new), d["OBJ"].dtype)); add["L"].append(d["L"][u]); add["TURN"].append((~turned).astype("u1"))
        if "UV2" in d: add["UV2"].append(cor(d["UV2"]))
        for k in d:
            if k.startswith("A_"): add[k].append(d[k][u])
        if "M_i" in d:
            at = np.full(nv, -1, "i8"); at[d["M_i"]] = np.arange(len(d["M_i"])); m = at[u]; g = m >= 0
            if g.any(): add["M_i"].append((np.flatnonzero(g) + ov).astype("u4")); add["M"].append(np.stack([d["M"][a][m[g]] - GAP * poses[a][u[g]] for a in range(len(poses))]).astype("f4"))
        if "follow_" + o["name"] in d: d["follow_" + o["name"] + ".in"] = d["follow_" + o["name"]][u - o["vfirst"]]
        new.append(dict(o, name=o["name"] + ".in", first=of, count=len(f), vfirst=ov, vcount=len(u), back=True)); of += len(f); ov += len(u)
    for k, a in add.items():
        if a: d[k] = np.concatenate([d[k]] + a, 1 if k == "M" else 0)
    q["objects"] = objs + new; assert len(d["T"]) == of and len(d["P"]) == ov; np.savez(f"{OUT}/.src_{s}.tmp.npz", **d); os.replace(f"{OUT}/.src_{s}.tmp.npz", f"{OUT}/src_{s}.npz"); json.dump(q, open(f"{OUT}/src_{s}.json", "w")); log(s, "second layer:", of - nf, "triangles", [(o["name"], o["count"]) for o in sorted(new, key=lambda o: -o["count"])[:14]])
