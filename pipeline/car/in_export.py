"""Joins every visible object of a set (cabin, driver, wheel) into one triangle list in car space and writes it with everything the materials and the later steps need:
BUILD_DIR/car_in/src_<set>.npz (arrays) and src_<set>.json (objects, materials, attribute names).
  P [V,3] position · L [V,3] coordinate inside its own object · T [F,3] corners · N [F,3,3] i16 corner normals · UV, UV2 [F,3,2] · MAT, OBJ [F] · A_<name> point attributes
  M_i, M [23,Vm,3] positions of the deforming parts at the steering angles (still in the rest position of the hands) · follow_<object> share of the head's movement (straps and cable between helmet and body)
Plus src_car.npz: P, T of the opaque body around the cabin (hides things from outside).
Usage: blender -b --python in_export.py -- [sets=cabin,driver,wheel,car]"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import in_scene as I, json
from in_scene import *

SKIP = ("SEAT_L_RAILS", "SEAT_R_RAILS")
BODY_NOT = ("GLASS", "TYRE", "RIM", "CALIPER", "UPRIGHT", "DISC", "SPRING", "SPOKE", "HUB", "LINER_WALL", "AUX_", "HEAD_", "CORNER_", "TAIL_", "fast_", "INTAKE")
MORPH = ("SUIT_JACKET", "GLOVE_L", "GLOVE_R", "HARNESS_SHOULDER"); ANGLES = list(range(-110, 111, 10))
U32 = 0xFFFFFFFF


def random_id(name):
    """Object Info > Random as Cycles computes it from the object's name."""
    h = 0
    for c in name.encode(): h = (h * 37 + c) & U32
    rot = lambda x, k: ((x << k) | (x >> (32 - k))) & U32; a = b = c = (0xDEADBEEF + 8 + 13) & U32; a = (a + h) & U32
    c ^= b; c = (c - rot(b, 14)) & U32; a ^= c; a = (a - rot(c, 11)) & U32; b ^= a; b = (b - rot(a, 25)) & U32; c ^= b; c = (c - rot(b, 16)) & U32
    a ^= c; a = (a - rot(c, 4)) & U32; b ^= a; b = (b - rot(a, 14)) & U32; c ^= b; c = (c - rot(b, 24)) & U32; return c / U32


def chain(o):
    out = []
    while o: out.append(base(o)); o = o.parent
    return out


def node(part, o, x):
    """Name of the moving part. x: middle of the object, tells the two paddles apart."""
    c = chain(o)
    if part == "cabin": return "shifter" if "SHIFTER_ROOT" in c else "handbrake" if "HANDBRAKE_ROOT" in c else "body"
    if part == "driver": return "hands" if "HANDS_SPIN" in c else "head" if "HEAD_ROOT" in c else "lead" if c[0] in ("TETHER_L", "TETHER_R", "INTERCOM_LEAD") else "cloth" if c[0] in MORPH else "body"
    if "Display" in c or c[0].startswith("Column"): return "body"
    return ("paddle_l" if x < hp.WHEEL_C[0] else "paddle_r") if c[0] == "Paddle" else "hands"


def wanted(part, o):
    if not visible(o) or base(o) in SKIP: return False
    return not (part == "wheel" and "Display" in chain(o) and (o.name.startswith("txt_") or o.name.startswith("Bar")))          # the game draws its own display


def grab(me, M):
    """(positions, local positions, triangles, corner normals, loop index of every corner, material slot of every triangle)"""
    n = len(me.vertices); L = np.empty(n * 3, "f4"); me.vertices.foreach_get("co", L); L = L.reshape(-1, 3); me.calc_loop_triangles(); t = me.loop_triangles; k = len(t)
    T = np.empty(k * 3, "i4"); t.foreach_get("vertices", T); lo = np.empty(k * 3, "i4"); t.foreach_get("loops", lo); mi = np.empty(k, "i4"); t.foreach_get("material_index", mi)
    cn = np.empty(len(me.loops) * 3, "f4"); me.corner_normals.foreach_get("vector", cn); cn = cn.reshape(-1, 3)[lo]; R = np.array(M)[:3, :3]; Ri = np.linalg.inv(R).T
    N = cn @ Ri.T; N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12); P = L @ R.T + np.array(M)[:3, 3]; T = T.reshape(-1, 3); N = N.reshape(-1, 3, 3); lo = lo.reshape(-1, 3)
    if np.linalg.det(R) < 0: T, N, lo = T[:, ::-1], N[:, ::-1], lo[:, ::-1]
    return P.astype("f4"), L, T, N, lo, mi


def body(S, dg):
    P, T, n = [], [], 0
    for o in S["car"]:
        if not visible(o) or base(o).startswith(BODY_NOT): continue
        me = evaluated(o, dg); p, _, t, _, _, _ = grab(me, o.matrix_world); bpy.data.meshes.remove(me); P.append(p); T.append(t + n); n += len(p)
    P, T = np.concatenate(P), np.concatenate(T).astype("u4"); c = P[T].mean(1); k = (c[:, 1] > -1.75) & (c[:, 1] < 1.95) & (c[:, 2] > .15); T = T[k]; u, i = np.unique(T, return_inverse=True); np.savez(f"{OUT}/src_car.npz", P=P[u], T=i.reshape(-1, 3).astype("u4")); log("car body", len(T), "triangles")


def main():
    a = args(); sets = a.get("sets", "cabin,driver,wheel,car").split(","); S = load(); dg = bpy.context.evaluated_depsgraph_get()
    if "car" in sets: body(S, dg); sets.remove("car")
    kinds = {}                                                                                # an attribute name can stand for a number in one object and for a vector in another
    for part in sets:
        for o in S[part]:
            if wanted(part, o) and o.type == "MESH":
                for x in o.data.attributes:
                    if x.domain == "POINT" and x.data_type in ("FLOAT", "FLOAT_VECTOR") and x.name not in ("position", "custom_normal"): kinds.setdefault((part, x.name), set()).add(x.data_type)
    for part in sets:
        P, L, T, N, UV, UV2, MAT, OBJ, mats, objs, A, nv = [], [], [], [], [], [], [], [], [], [], {}, 0; morph = []; nf = 0
        for o in sorted((o for o in S[part] if wanted(part, o)), key=lambda o: o.name):
            me = evaluated(o, dg); p, l, t, n, lo, mi = grab(me, o.matrix_world)
            if not len(t): bpy.data.meshes.remove(me); log("empty", o.name); continue
            slots = [(m.name if m else None) for m in me.materials] or [None]; ids = []
            for s in slots:
                if s not in mats: mats.append(s)
                ids.append(mats.index(s))
            mi = np.minimum(mi, len(slots) - 1); used = sorted({slots[i] or "-" for i in np.unique(mi)})
            uv = np.zeros((len(t), 3, 2), "f4"); uv2 = None
            for u in me.uv_layers:
                d = np.empty(len(me.loops) * 2, "f4"); u.uv.foreach_get("vector", d); d = d.reshape(-1, 2)[lo]
                if u.name == "mask": uv2 = d
                elif u.active_render or u.name == "UVMap": uv = d
            at = []
            for x in me.attributes:
                if x.domain != "POINT" or (part, x.name) not in kinds or x.data_type not in ("FLOAT", "FLOAT_VECTOR"): continue
                v3 = x.data_type == "FLOAT_VECTOR"; d = np.empty(len(p) * (3 if v3 else 1), "f4"); x.data.foreach_get("vector" if v3 else "value", d); d = d.reshape(-1, 3) if v3 else d
                nm = x.name + ("_v" if v3 and len(kinds[(part, x.name)]) > 1 else ""); A.setdefault(nm, []).append((nv, d)); at.append([x.name, nm])
            if base(o) in MORPH: morph.append((o, nv, len(p)))
            objs.append(dict(name=o.name, node=node(part, o, float(p[:, 0].mean())), first=nf, count=len(t), vfirst=nv, vcount=len(p), random=random_id(o.name), matrix=[list(r) for r in o.matrix_world], mats=used, attrs=at, uv=len(me.uv_layers) > 0, chain=chain(o)[1:]))
            P.append(p); L.append(l); T.append(t + nv); N.append(np.round(n * 32767).astype("i2")); UV.append(uv.astype("f4")); UV2.append((len(objs) - 1, uv2)); MAT.append(np.array(ids, "u2")[mi]); OBJ.append(np.full(len(t), len(objs) - 1, "u2")); nv += len(p); nf += len(t)
            bpy.data.meshes.remove(me)
        d = dict(P=np.concatenate(P), L=np.concatenate(L), T=np.concatenate(T).astype("u4"), N=np.concatenate(N), UV=np.concatenate(UV), MAT=np.concatenate(MAT), OBJ=np.concatenate(OBJ))
        if any(u is not None for _, u in UV2): d["UV2"] = np.concatenate([(u if u is not None else np.zeros((objs[i]["count"], 3, 2), "f4")).astype("f4") for i, u in UV2])
        for k, v in A.items():
            z = np.zeros((nv, 3) if v[0][1].ndim == 2 else nv, "f4")
            for f, x in v: z[f:f + len(x)] = x
            d["A_" + k] = z
        if morph:
            import driver_rig as DR
            keep = {o.name: o.matrix_world.copy() for o, _, _ in morph}; sh = np.empty((len(ANGLES), sum(c for _, _, c in morph), 3), "f4")
            for i, an in enumerate(ANGLES):
                DR.apply_steering(float(an)); bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); at = 0
                for o, f, c in morph:
                    me = evaluated(o, dg); q = np.empty(c * 3, "f4"); assert len(me.vertices) == c; me.vertices.foreach_get("co", q); bpy.data.meshes.remove(me); R = np.array(keep[o.name]); sh[i, at:at + c] = q.reshape(-1, 3) @ R[:3, :3].T + R[:3, 3]; at += c
            DR.apply_steering(0.0); bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); d["M_i"] = np.concatenate([np.arange(f, f + c) for _, f, c in morph]).astype("u4"); d["M"] = sh
            log("largest rest difference", float(np.abs(sh[ANGLES.index(0)] - d["P"][d["M_i"]]).max()), "largest offset", float(np.abs(sh - d["P"][d["M_i"]]).max()))
        lead = [(o, x) for o, x in ((o, next((x for x in objs if x["name"] == o.name), None)) for o in S[part]) if x and x["node"] == "lead"]
        if lead:                                                                              # move the head by 1 cm and look how far every point comes along
            h = next(o for o in S[part] if base(o) == "HEAD_ROOT"); w = {o.name: np.zeros(x["vcount"], "f4") for o, x in lead}
            for ax in range(3):
                h.location[ax] += .01; bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get()
                for o, x in lead: me = evaluated(o, dg); q = np.empty(x["vcount"] * 3, "f4"); me.vertices.foreach_get("co", q); bpy.data.meshes.remove(me); M = np.array(o.evaluated_get(dg).matrix_world); w[o.name] += ((q.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]) - d["P"][x["vfirst"]:x["vfirst"] + x["vcount"]])[:, ax] / .03
                h.location[ax] -= .01; bpy.context.view_layer.update()
            dg = bpy.context.evaluated_depsgraph_get(); d.update({"follow_" + k: np.clip(v, 0, 1) for k, v in w.items()}); log("follow the head", {k: (round(float(v.min()), 3), round(float(v.max()), 3)) for k, v in w.items()})
        np.savez(f"{OUT}/src_{part}.npz", **d); json.dump(dict(objects=objs, materials=mats, angles=ANGLES), open(f"{OUT}/src_{part}.json", "w"))
        log(part, len(objs), "objects", nf, "triangles", nv, "vertices", len(mats), "materials", {k: v.shape for k, v in d.items()}); nn = [o["name"] for o in objs if "-" in o["mats"]]; log("no material:", nn)
        log("triangles per node", {k: sum(o["count"] for o in objs if o["node"] == k) for k in sorted({o["node"] for o in objs})})


main()
