"""Runs in Blender. Puts the packs of the stage back into a scene, next to what the film builds at the same place: the proof that nothing got lost or turned on the way.

    blender -b --python pipeline/stage/look.py -- check s0=100 s1=220                      every instance of scatter.pack against the matrices of the film's geometry nodes
    blender -b --python pipeline/stage/look.py -- litter s=118 cam=low out=a.png           two pictures of the road: _film (its own litter) and _game (litter.pack)

Reads the raw packs from BUILD_DIR/stage. Posts, tape, signs … are compared in the browser: props_ref.py makes the pictures of the film, test/stage_props.html those of the game."""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from film import BUILD, FILM, R, read_pack
import bpy, numpy as np
import rk, env_scene as E, side_plan as PL
from mathutils import Matrix, Quaternion
from mathutils.kdtree import KDTree

a = sys.argv[sys.argv.index("--") + 1:]; mode = a[0]; o = dict(x.split("=", 1) for x in a[1:]); TAU = 2 * math.pi


def decode(meta, inst):
    """16 bytes per instance -> places, turn / tilt matrices, scales, variants."""
    w = inst.reshape(-1, 16).copy().view(np.uint32); p = w[:, :3].copy().view(np.float32).astype(float); q = w[:, 3]; v = (q >> 24).astype(int); u = np.array([t or .04 for t in meta["tilt"]])[v]
    return p, euler(((q >> 16 & 15).astype(float) - 8) * u, ((q >> 20 & 15).astype(float) - 8) * u, (q & 255) / 256 * TAU), (q >> 8 & 255) / 100, v


def euler(x, y, z):
    cx, sx, cy, sy, cz, sz = np.cos(x), np.sin(x), np.cos(y), np.sin(y), np.cos(z), np.sin(z); return np.stack([np.stack([cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx], -1), np.stack([sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx], -1), np.stack([-sy, cy * sx, cy * cx], -1)], 1)


def instances():
    """Everything that geometry nodes put into the scene: name of the mesh, matrix."""
    names, M = [], []
    for i in bpy.context.evaluated_depsgraph_get().object_instances:
        if i.is_instance: names.append(i.object.name); M.append([x for r in i.matrix_world for x in r])
    return names, np.array(M).reshape(-1, 4, 4)


def check():
    s0, s1 = float(o.get("s0", 100)), float(o.get("s1", 220)); rk.reset(); C = rk.collection("ENV"); lib = {}; tri = lambda n: rk.mesh(n, [(0, 0, 0), (1, 0, 0), (0, 1, 0)], np.array([[0, 1, 2]]), None, smooth=None, col=hid); hid = bpy.data.collections.new("LIB")
    for c, names in PL.CLASSES.items(): lib[c] = {l: [tri(f"{n}|{l}") for n in names] for l in range(3)}
    E.build_scatter(s0, s1, lib, col=C); import road_litter as RL, road_mat; ter = road_mat.Terrain(0, R.L); RL.build(s0, s1, (0, R.L), C, lambda s, d: road_mat.shape(s, d, ter)); names, M = instances(); print(len(names), "instances in Blender")
    meta, A = read_pack(os.path.join(BUILD, "scatter.pack")); p, Q, sc, v = decode(meta, A["inst"]); lm, _ = read_pack(os.path.join(BUILD, "litter.pack")); base = dict(leaf=.036, stone=.0165, crumb=.040, mud=.055, twig=.130, spray=.120, sprout=.080, moss=.055)
    kd = KDTree(len(p)); [kd.insert(x, i) for i, x in enumerate(p)]; kd.balance(); st = {}
    for n, m in zip(names, M):
        n = n.split("_", 1)[1] if n[:3].isdigit() else n; lit = n.startswith("rl_"); kind = "litter_" + "".join(c for c in n[3:] if c.isalpha()) if lit else n.split("|")[0]; kind = kind.replace("tuft", "sprout")
        best = None
        for x, i, dist in kd.find_range(m[:3, 3], .012):
            name = meta["variants"][v[i]]
            if (name.rsplit("_", 1)[0].replace("_back", "") != kind[7:]) if lit else name != kind: continue
            size = np.linalg.norm(m[:3, 0]); g = sc[i] * (base[kind[7:]] if lit else 1); T = Q[i] @ np.diag([-1, 1, -1]) if "_back" in name else Q[i]; ang = math.degrees(math.acos(max(-1, min(1, (np.trace(T.T @ (m[:3, :3] / size)) - 1) / 2)))); e = (dist, abs(g / size - 1), ang, lit and "_back" not in name and kind == "litter_leaf" and int(name[-2:]) != int("".join(c for c in n if c.isdigit())))
            if best is None or e[2] < best[2]: best = e
        k = kind if lit else kind.rsplit("_", 1)[0]; st.setdefault(k, []).append(best)
    print(f"{'kind':18s}{'things':>8s}{'missing':>9s}  place max mm   scale max %   direction mean / max degrees")
    for k in sorted(st): q = [e for e in st[k] if e]; print(f"{k:18s}{len(st[k]):8d}{len(st[k]) - len(q):9d}" + (f"{max(e[0] for e in q) * 1000:11.2f}{max(e[1] for e in q) * 100:14.2f}{np.mean([e[2] for e in q]):16.2f} / {max(e[2] for e in q):.1f}" + (f"   other shape: {sum(e[3] for e in q)}" if k == "litter_leaf" else "") if q else ""))


# ================================================================ pictures
def cam(s, kind):
    d = float(o.get("d", .3)); yaw = float(o.get("yaw", 0)); return E.eye_camera(s, d, yaw=float(o.get("yaw", 8))) if kind == "eye" else E.eye_camera(s, d, .45, yaw, -14, 50) if kind == "low" else E.eye_camera(s, d, .28, yaw, -24, 38) if kind == "near" else E.eye_camera(s, d, 1.6, yaw, -35, 60) if kind == "down" else E.eye_camera(s, d, float(o.get("h", 1.6)), yaw, float(o.get("pitch", -5)), float(o.get("fov", 30)))


def leafy():
    """Vertex colours, wet: a stand-in for the shader of the game."""
    m = E.G("GAME_leaf", (.5, .5, .5), .3); c = m.n("Attribute"); c.attribute_name = "col"; m.set(m.b, "Base Color", c.outputs["Color"]); r = m.n("Attribute"); r.attribute_name = "rough"; m.set(m.b, "Roughness", r.outputs["Fac"]); return E.fogged(m.mat)


def game_litter(s0, s1, col, lod=0):
    meta, A = read_pack(os.path.join(BUILD, "scatter.pack")); lm, L = read_pack(os.path.join(BUILD, "litter.pack")); p, Q, sc, v = decode(meta, A["inst"]); s = A["sd"][:, 0] / 20; mat = leafy(); hid = bpy.data.collections.new("GAMELIB"); vb, ib = L["vb"], L["ib"]
    for c in meta["classes"]:
        if c["name"] not in meta["litter"]: continue
        i = np.arange(c["first"], c["first"] + c["count"]); i = i[(s[i] > s0) & (s[i] < s1)]
        for k in np.unique(v[i]):
            q = lm["variants"][meta["variants"][k]]; part = q["lods"][min(lod, len(q["lods"]) - 1)]["parts"][0]; f = ib[part["first"]:part["first"] + part["count"]].reshape(-1, 3); u, F = np.unique(f, return_inverse=True); b = vb[u].copy(); V = b[:, :6].copy().view(np.uint16) / 65535 * q["size"] + q["lo"]; ob = rk.mesh("g_" + meta["variants"][k], V, F.reshape(-1, 3), mat, smooth=None, col=hid); me = ob.data
            c4 = b[:, 12:15] / 255; c4 = np.where(c4 <= .04045, c4 / 12.92, ((c4 + .055) / 1.055) ** 2.4); at = me.attributes.new("col", "FLOAT_COLOR", "POINT"); at.data.foreach_set("color", np.c_[c4, np.ones(len(c4))].astype(np.float32).ravel()); at = me.attributes.new("rough", "FLOAT", "POINT"); at.data.foreach_set("value", (b[:, 15] / 255).astype(np.float32))
            n = b[:, 8:10].copy().view(np.int8) / 127; z = 1 - np.abs(n).sum(1); t = np.maximum(-z, 0); N = np.c_[n - np.where(n >= 0, 1, -1) * t[:, None], z]; N /= np.linalg.norm(N, axis=1, keepdims=True); me.polygons.foreach_set("use_smooth", np.ones(len(me.polygons), bool)); me.normals_split_custom_set_from_vertices(N.tolist()); j = i[v[i] == k]
            rot = np.array([Matrix(m).to_euler("XYZ")[:] for m in Q[j].tolist()]); E.instancer("g_" + meta["variants"][k], [ob], p[j], rot, sc[j], np.zeros(len(j), int), col)


def scene(s0, s1, game):
    rk.reset(); C = rk.collection("ENV"); E.sky(); bpy.context.scene["t0"] = 0.0; E.build_road(s0, s1, col=C, litter=mode != "litter" or not game); E.build_terrain(s0, s1, col=C)
    if mode == "litter" and game: game_litter(s0, s1, C, int(o.get("lod", 0)))
    if o.get("plants", "0") != "0": import veg_lib; E.build_scatter(s0, s1, veg_lib.load(), col=C, reach=60)


if mode == "check": check()
else:
    for s in [float(x) for x in o["s"].split(",")]:
        for game in [bool(int(x)) for x in o.get("which", "0,1").split(",")]:
            scene(max(0, s - float(o.get("back", 6))), s + float(o.get("ahead", 45)), game); cam(s, o.get("cam", "low")); f, x = os.path.splitext(o.get("out", mode + ".png")); rk.render(os.path.join(BUILD, f"{f}_{s:04.0f}_{'game' if game else 'film'}{x}"), int(o.get("w", 1280)), int(o.get("h_", 720)), int(o.get("spp", 48)), exposure=float(o.get("ev", 0)))
