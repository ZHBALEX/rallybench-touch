"""What can be seen of the inside of the car, from the camera of the film (head moved by 15 cm, turned by up to 60 degrees) and from outside through the windows? Triangle by triangle, with rays.
Writes BUILD_DIR/car_in/see_<set>.npz: flag (bit 0 film frame, 1 head turned up to 40 deg, 2 up to 60 deg, 3 outside), need (texels per metre for one texel per pixel at 2560 px), keep, flip (seen from its back only).
Moving parts are tested in several positions and never hide the parts that stand still. Usage: python in_see.py [what=tidy: only the last step]"""
import in_lib as I, numpy as np, json, math
from in_lib import OUT, SETS, log

EYE = np.array((0.250, -1.000, 1.240)); AIM = np.array((-0.170, 0.685, 0.972)); HFOV = 66.0; WIDTH, HEIGHT = 2560, 1440                        # CAM_HERO of the film
WHEEL_C = np.array((-0.365, 0.150, 0.868)); TILT = math.radians(21.0); NECK = np.array((-0.365, -0.430, 1.012))


def cam():
    d = AIM - EYE; d /= np.linalg.norm(d); tx = math.tan(math.radians(HFOV / 2)); return [math.atan2(d[0], d[1]), math.asin(d[2]), tx, tx * HEIGHT / WIDTH, math.radians(40), math.radians(60), math.radians(25), WIDTH / 2 / tx]


def eyes_in():
    e = [(EYE, 1, 1.0)]
    for x in (-1, 0, 1):
        for y in (-1, 0, 1):
            for z in (-1, 0, 1):
                if (x, y, z) != (0, 0, 0) and abs(x) + abs(y) + abs(z) != 2: e.append((EYE + .15 * np.array((x, y, z)) * (.8 if abs(x) + abs(y) + abs(z) == 3 else 1), 0, 1.0))
    return e


def eyes_out():
    e = []
    for r, zs in ((2.6, (.7, 1.25, 2.0, 3.0)), (5.0, (1.0, 2.4))):
        for z in zs:
            for a in range(0, 360, 20 if r < 3 else 30): e.append((np.array((math.sin(math.radians(a)) * r * .8, -.2 + math.cos(math.radians(a)) * r * 1.1, z)), 2, .22))
    return e


def rot(axis, a):
    x, y, z = np.asarray(axis, "f8") / np.linalg.norm(axis); c, s = math.cos(a), math.sin(a); K = np.array(((0, -z, y), (z, 0, -x), (-y, x, 0))); return np.eye(3) + s * K + (1 - c) * K @ K
def spin(P, deg): R = rot((0, -math.cos(TILT), math.sin(TILT)), -math.radians(deg)); return ((P - WHEEL_C) @ R.T + WHEEL_C).astype("f4")        # as the driver sees it: clockwise
def head(P, yaw, pitch, roll=0): R = rot((0, 0, 1), -math.radians(yaw)) @ rot((1, 0, 0), math.radians(pitch)) @ rot((0, 1, 0), math.radians(roll)); return ((P - NECK) @ R.T + NECK).astype("f4")


def load(s): d = dict(np.load(f"{OUT}/src_{s}.npz")); d["info"] = json.load(open(f"{OUT}/src_{s}.json")); d["node"] = np.array([o["node"] for o in d["info"]["objects"]])[d["OBJ"]]; return d


def tidy():
    """Second layers (in_double.py) stay only where their own front is what the eyes see; they are never turned over."""
    import scipy.sparse as sp, scipy.sparse.csgraph as cg
    for s in SETS:
        d = load(s); back = np.array([bool(o.get("back")) for o in d["info"]["objects"]])[d["OBJ"]]; v = dict(np.load(f"{OUT}/see_{s}.npz"))
        if not back.any(): continue
        k = np.flatnonzero(back & v["keep"]); t = I.weld(d["P"])[d["T"][k]]; n = int(t.max()) + 1; c = cg.connected_components(sp.coo_matrix((np.ones(len(t) * 2), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), (n, n)), False)[1][t[:, 0]]; f, b = (np.bincount(c, v["side"][k, i]) for i in (0, 1)); good = (f > b) & (f > .2); v["flip"][back] = False; v["keep"][k] = good[c]; v["flag"][back & ~v["keep"]] = 0; np.savez(f"{OUT}/see_{s}.npz", **v); log(s, "second layers kept", int(v["keep"][back].sum()), "of", int(back.sum()))


def main():
    D = {s: load(s) for s in SETS}; car = np.load(f"{OUT}/src_car.npz"); CM = cam(); Ein, Eout = eyes_in(), eyes_out(); log("eyes", len(Ein), len(Eout))
    R = {s: [np.zeros(len(D[s]["T"]), "u1"), np.zeros(len(D[s]["T"]), "f4"), np.zeros((len(D[s]["T"]), 2), "f4")] for s in SETS}
    clear = {s: np.array([m in ("CAB_InstrumentGlass", "CAB_Water") for m in D[s]["info"]["materials"]])[D[s]["MAT"]] for s in SETS}                                  # does not hide anything

    def join(q):
        P, T, n = [], [], 0
        for a, t in q: u, i = np.unique(t, return_inverse=True); P.append(a[u]); T.append(i.reshape(-1, 3) + n); n += len(u)
        return I.Bvh(np.concatenate(P), np.concatenate(T))
    def add(s, f, r): R[s][0][f] |= r[0]; R[s][1][f] = np.maximum(R[s][1][f], r[1]); R[s][2][f] += r[2]
    still = join([(D[s]["P"], D[s]["T"][(D[s]["node"] == "body") & ~clear[s]]) for s in SETS]); body = I.Bvh(car["P"], car["T"]); log("ray structures ready")
    for s in SETS:                                                                            # parts that stand still
        f = np.flatnonzero(D[s]["node"] == "body"); T = D[s]["T"][f]; add(s, f, I.visible([still], D[s]["P"], T, Ein, CM)); add(s, f, I.visible([still, body], D[s]["P"], T, Eout, CM)); log(s, "body", len(f), "seen", int((R[s][0][f] > 0).sum()))
    for s, nd in (("cabin", "shifter"), ("cabin", "handbrake"), ("driver", "lead")):          # levers, straps: they hide themselves
        f = np.flatnonzero(D[s]["node"] == nd); T = D[s]["T"][f]; own = join([(D[s]["P"], T)]); add(s, f, I.visible([still, own], D[s]["P"], T, Ein, CM)); add(s, f, I.visible([still, body, own], D[s]["P"], T, Eout, CM)); log(s, nd, len(f), "seen", int((R[s][0][f] > 0).sum()))
    hs = {s: np.flatnonzero(np.char.startswith(D[s]["node"], "hands") | np.char.startswith(D[s]["node"], "paddle")) for s in ("driver", "wheel")}
    ci = np.flatnonzero(D["driver"]["node"] == "cloth"); M, Mi, ang = D["driver"]["M"], D["driver"]["M_i"], D["driver"]["info"]["angles"]
    for a in (0, -110, -60, 60, 110):                                                         # hands and wheel turned, sleeves in the matching shape
        Pd = D["driver"]["P"].copy(); Pd[Mi] = M[ang.index(a)]; Pw = spin(D["wheel"]["P"], a); g = Pd.copy(); u = np.unique(D["driver"]["T"][hs["driver"]]); g[u] = spin(Pd[u], a); own = join([(g, D["driver"]["T"][hs["driver"]]), (Pw, D["wheel"]["T"][hs["wheel"]])])
        for s, P in (("driver", g), ("wheel", Pw)): f = hs[s]; add(s, f, I.visible([still, own], P, D[s]["T"][f], Ein, CM)); add(s, f, I.visible([still, body, own], P, D[s]["T"][f], Eout, CM)) if a in (0, -60, 60) else None
        cl = I.Bvh(Pd, D["driver"]["T"][ci]); f = ci; add("driver", f, I.visible([still, cl], Pd, D["driver"]["T"][f], Ein, CM)); add("driver", f, I.visible([still, body, cl], Pd, D["driver"]["T"][f], Eout, CM)) if a in (0, -60, 60) else None
        log("steering", a, {s: int((R[s][0][hs[s]] > 0).sum()) for s in hs}, "cloth", int((R["driver"][0][ci] > 0).sum()))
    f = np.flatnonzero(D["driver"]["node"] == "head")
    for yaw, pitch in ((0, 0), (-40, 0), (40, 0), (0, 15), (0, -15)): P = head(D["driver"]["P"], yaw, pitch); own = I.Bvh(P, D["driver"]["T"][f]); add("driver", f, I.visible([still, own], P, D["driver"]["T"][f], Ein, CM)); add("driver", f, I.visible([still, body, own], P, D["driver"]["T"][f], Eout, CM)) if not pitch else None
    log("head seen", int((R["driver"][0][f] > 0).sum()), "of", len(f))
    for s in SETS:
        d = D[s]; fl, need, side = R[s]; W = I.weld(d["P"]); T = W[d["T"]]; key = T.astype("i8"); no = d["OBJ"].astype("i8")
        for _ in range(2):                                                                    # neighbours of visible triangles stay too
            v = np.zeros(int(W.max()) + 1, "u1"); [np.bitwise_or.at(v, T[fl > 0][:, k], fl[fl > 0]) for k in range(3)]; q = v[T[:, 0]] | v[T[:, 1]] | v[T[:, 2]]; new = (fl == 0) & (q > 0); fl = np.where(new, q, fl)
        nm = np.zeros(int(W.max()) + 1, "f4"); [np.maximum.at(nm, T[:, k], need) for k in range(3)]; need = np.where(need > 0, need, nm[T].max(1)); keep = fl > 0
        # patches that face away from every eye are turned over; a patch = triangles joined through shared points within one object
        import scipy.sparse as sp, scipy.sparse.csgraph as cg
        kf = np.flatnonzero(keep); t = T[kf]; n = int(W.max()) + 1; comp = cg.connected_components(sp.coo_matrix((np.ones(len(t) * 2), (np.r_[t[:, 0], t[:, 1]], np.r_[t[:, 1], t[:, 2]])), (n, n)), False)[1][t[:, 0]]
        p = d["P"][d["T"][kf]]; ar = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1) / 2; fr, bk = (np.bincount(comp, np.minimum(side[kf, i], 4) * ar) for i in (0, 1)); flip = np.zeros(len(T), bool); flip[kf] = (bk > fr)[comp]
        np.savez(f"{OUT}/see_{s}.npz", flag=fl, need=need.astype("f4"), keep=keep, flip=flip, side=side); pa = np.zeros(len(T)); pa[kf] = ar
        log(s, "keep", int(keep.sum()), "of", len(T), "film frame", int((fl & 1 > 0).sum()), "head 40", int((fl & 2 > 0).sum()), "flipped", int(flip.sum()), "area kept %.2f m2" % pa.sum(), "wanted texels %.2f M" % ((pa * need ** 2).sum() / 1e6), "film frame %.2f M" % ((pa * need ** 2)[fl & 1 > 0].sum() / 1e6))
        ob = np.array([o["name"] for o in d["info"]["objects"]]); bad = sorted({(ob[i], int(flip[d["OBJ"] == i].sum())) for i in np.unique(d["OBJ"][flip])}, key=lambda x: -x[1]); log("turned over:", bad[:25])


if __name__ == "__main__":
    if I.args().get("what") != "tidy": main()
    tidy()
