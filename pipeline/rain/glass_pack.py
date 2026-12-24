"""Windscreen and wiper of the film as game meshes, with the little atlas of the wiper.
   blender -b film/assets/rain.blend --python pipeline/rain/glass_pack.py -- out=public/assets/rain [size=2048x1024] [spp=16]        (FILM_DIR, BUILD_DIR; Cycles on the processor is enough)
Writes BUILD_DIR/rain/glass.raw.pack (then: node pipeline/lib/squeeze.mjs <raw> public/assets/rain/glass.pack) and wiper_base / _nrm / _orm.avif through BUILD_DIR/rain/wiper_*.png.

Vertex format and nodes as in docs/ASSETS.md (car sets). Rest pose = blade straight up. Nodes: WS_GLASS (uv = place on the pane, 0 ... 1, v = 0 at the bottom), WIPER_BASE (does not move), WIPER_ARM, WIPER_HINGE, WIPER_BLADE.
The blade follows the curved glass and its lip leans away from the motion: `shapes` holds the offsets of its vertices for bend = 1 and lip = 1, position = rest + bend * a + lip * b, then the frame of the node (src/rain/wiper.ts: pose, wiperFrames)."""
import json, math, os, sys
FILM, B = os.environ["FILM_DIR"], os.path.join(os.environ["BUILD_DIR"], "rain"); HERE = os.path.dirname(os.path.abspath(__file__)); sys.dont_write_bytecode = True; sys.path[:0] = [os.path.join(FILM, "assets"), os.path.join(HERE, "..", "lib")]
import bpy, numpy as np, pack
from mathutils import Matrix                                             # nested lists would be read column by column
import hardpoints as hp, rain_geom as geom, wiper
opt = dict(size="2048x1024", spp="16"); opt.update(a.split("=", 1) for a in sys.argv[sys.argv.index("--") + 1:]); TW, TH = (int(k) for k in opt["size"].split("x")); os.makedirs(B, exist_ok=True); D = bpy.data
S = bpy.context.scene; S.render.engine = "CYCLES"; S.cycles.device = "CPU"; S.cycles.samples = int(opt["spp"]); S.cycles.use_denoising = False
for c in D.collections:                                                          # everything has to be in the view layer
    if c.name not in S.collection.children and c.name == "RAIN": S.collection.children.link(c)

# ---------------------------------------------------------------- frames of the rest pose (blade straight up)
F = wiper._fit(); g = lambda n, a: float(np.interp(a, F["a"], F[n])); O, A, e1, e2 = wiper.basis(); root = np.eye(4); root[:3] = np.column_stack([e1, e2, A, O])


def turn(axis, a): c, s = math.cos(a), math.sin(a); m = np.eye(4); i, j = {"z": (0, 1), "y": (2, 0)}[axis]; m[i, i] = m[j, j] = c; m[i, j] = -s; m[j, i] = s; return m
def shift(x, y, z): m = np.eye(4); m[:3, 3] = x, y, z; return m
def frames(a):
    arm = root @ turn("z", a); hinge = -math.atan2(g("pin", a) - wiper.Z_HINGE, wiper.R_PIN - wiper.R_HINGE); return dict(WIPER_BASE=root, WIPER_ARM=arm, WIPER_HINGE=arm @ shift(wiper.R_HINGE, 0, wiper.Z_HINGE) @ turn("y", hinge), WIPER_BLADE=arm @ shift(wiper.R_PIN, 0, g("z", a)) @ turn("y", g("pitch", a)))


REST = frames(0.0); PART = dict(w_tube="WIPER_BASE", WIPER_BOOT="WIPER_BASE", WIPER_HEAD_MESH="WIPER_ARM", WIPER_ARM_MESH="WIPER_HINGE", WIPER_BEADS_A="WIPER_HINGE", WIPER_BLADE_MESH="WIPER_BLADE", WIPER_BEADS_B="WIPER_BLADE")

# ---------------------------------------------------------------- one mesh of all parts with one atlas
keys = {}; blade = D.objects["WIPER_BLADE_MESH"]; co = lambda d: (lambda a: (d.foreach_get("co", a), a.reshape(-1, 3).astype(np.float64))[1])(np.empty(len(d) * 3, np.float32)); kb = blade.data.shape_keys.key_blocks; basis = co(kb["Basis"].data); keys = {k: co(kb[k].data) - basis for k in ("bend", "lip")}
obs = []
for n, node in PART.items():
    o = D.objects[n]; me = o.data.copy(); q = D.objects.new("x_" + n, me); S.collection.objects.link(q)
    if me.shape_keys: q.shape_key_clear()
    L = np.array(o.matrix_local) if o.parent and o.parent.name == ("WIPER_ROOT" if node == "WIPER_BASE" else node) else np.eye(4); me.transform(Matrix([[float(x) for x in r] for r in REST[node] @ L])); me.update()
    for a, v in (("node", list(REST).index(node)), ("bead", int("BEADS" in n))): t = me.attributes.new(a, "INT", "FACE"); t.data.foreach_set("value", np.full(len(me.polygons), v, np.int32))
    t = me.attributes.new("src", "INT", "POINT"); t.data.foreach_set("value", np.arange(len(me.vertices), dtype=np.int32)); obs.append(q)
bpy.ops.object.select_all(action="DESELECT"); [q.select_set(True) for q in obs]; bpy.context.view_layer.objects.active = obs[0]
for q in obs:
    while q.data.uv_layers: q.data.uv_layers.remove(q.data.uv_layers[0])
    q.data.uv_layers.new(name="atlas")
bpy.ops.object.join(); J = bpy.context.view_layer.objects.active; J.name = "wiper"; me = J.data
bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT"); bpy.ops.mesh.quads_convert_to_tris(quad_method="BEAUTY", ngon_method="BEAUTY"); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0, area_weight=0.0, correct_aspect=True); bpy.ops.uv.select_all(action="SELECT"); bpy.ops.uv.average_islands_scale()
bpy.context.scene.tool_settings.use_uv_select_sync = False
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=0.0016, shape_method="CONCAVE"); bpy.ops.object.mode_set(mode="OBJECT")

# ---------------------------------------------------------------- atlas
D.objects["WS_GLASS"].hide_render = True
for o in D.objects: o.hide_render = o is not J
S.render.bake.margin = 6; img = lambda n: D.images.new(n, TW, TH, alpha=False, float_buffer=True)


def bake(kind, name, source=None, spp=None):
    im = img(name); undo = []; S.cycles.samples = spp or int(opt["spp"])
    for m in me.materials:
        t = m.node_tree; k = t.nodes.new("ShaderNodeTexImage"); k.image = im; t.nodes.active = k; undo.append((t, k, None))
        if source:
            out = next(n for n in t.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output); old = out.inputs[0].links[0].from_socket; e = t.nodes.new("ShaderNodeEmission"); p = next((n for n in t.nodes if n.type == "BSDF_PRINCIPLED"), None); v = source(m, p)
            if isinstance(v, bpy.types.NodeSocket): t.links.new(v, e.inputs[0])
            else: e.inputs[0].default_value = v
            t.links.new(e.outputs[0], out.inputs[0]); undo.append((t, e, (old, out)))
    bpy.ops.object.bake(type=kind, use_clear=True, margin=6)
    for t, n, back in undo:
        if back: t.links.new(back[0], back[1].inputs[0])
        t.nodes.remove(n)
    a = np.empty(TW * TH * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(TH, TW, 4)[::-1, :, :3]


def pick(name, bead):
    def f(m, p):
        if m.name.startswith("wiper_bead"): return (*bead, 1)
        s = p.inputs[name]
        if s.is_linked: return s.links[0].from_socket
        v = s.default_value; return tuple(v) if hasattr(v, "__len__") else (v, v, v, 1)
    return f


base = bake("EMIT", "base", pick("Base Color", (.012, .013, .014))); rough = bake("EMIT", "rough", pick("Roughness", (.04,) * 3))[..., 0]; metal = bake("EMIT", "metal", pick("Metallic", (0,) * 3), 1)[..., 0]; coat = bake("EMIT", "coat", pick("Coat Weight", (0,) * 3))[..., 0]
S.render.bake.normal_space = "TANGENT"; nrm = bake("NORMAL", "nrm", None, 32)
w = D.worlds.new("ao"); S.world = w; w.light_settings.distance = .03; ao = bake("AO", "ao", None, 128)[..., 0]
np.savez_compressed(os.path.join(B, "wiper_maps.npz"), base=base.astype(np.float16), nrm=nrm.astype(np.float16), rough=rough.astype(np.float16), metal=metal.astype(np.float16), coat=coat.astype(np.float16), ao=ao.astype(np.float16))

# ---------------------------------------------------------------- vertices
def corners(me, uvname):
    """Corners as unique rows: position, normal, tangent, uv, plus the number of the vertex and of the part."""
    me.calc_tangents(uvmap=uvname); me.calc_loop_triangles(); n = len(me.loops); f = lambda c, a, k, t=np.float32: (lambda x: (c.foreach_get(a, x), x.reshape(-1, k) if k > 1 else x)[1])(np.empty(len(c) * k, t))
    vi = f(me.loops, "vertex_index", 1, np.int32); return dict(vi=vi, pos=f(me.vertices, "co", 3)[vi], nrm=f(me.loops, "normal", 3), tan=f(me.loops, "tangent", 3), sign=f(me.loops, "bitangent_sign", 1), uv=f(me.uv_layers[uvname].data, "uv", 2), tri=f(me.loop_triangles, "loops", 3, np.int32), poly=f(me.loop_triangles, "polygon_index", 1, np.int32))


VB, IB, NODES, first, nv, MORPH = [], [], [], 0, 0, None
def add(name, kind, c, tri, uv, pivot, parent, split=None, src=None):
    """One node. split = [(name of the draw, mask of the triangles)]"""
    global first, nv, MORPH
    used, inv = np.unique(tri.ravel(), return_inverse=True); pos, nrm = c["pos"][used], c["nrm"][used]; lo = pos.min(0) - 1e-5; size = pos.max(0) + 1e-5 - lo; t = np.concatenate([pack.oct_encode(c["tan"][used]), np.sign(c["sign"][used])[:, None], 0 * c["sign"][used][:, None]], 1)
    row = pack.interleave(pack.unorm(np.concatenate([(pos - lo) / size, 0 * pos[:, :1]], 1), 16), pack.snorm(pack.oct_encode(nrm), 16), pack.snorm(t, 8), pack.unorm(uv[used], 16))
    extra = np.zeros((len(row), 4), np.uint8) if src is None else src[used].astype("<i4").view(np.uint8).reshape(-1, 4); q, idx, back = np.unique(np.concatenate([row, extra], 1), axis=0, return_index=True, return_inverse=True); back = back.ravel(); T = back[inv.reshape(-1, 3)]; ok = (T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2]); draws = []
    for nm, m in split or [(name, np.ones(len(T), bool))]:
        k = T[m & ok]; draws.append(dict(kind=kind, first=first, count=int(k.size), hero=1, name=nm)); IB.append(k + nv); first += k.size
    if src is not None: MORPH = (nv, src[used][idx], nrm[idx])
    VB.append(q[:, :20]); NODES.append(dict(name=name, parent=parent, lo=[round(float(x), 7) for x in lo], size=[round(float(x), 7) for x in size], pivot=[round(float(x), 7) for x in pivot[:3, 3]], axes=[[round(float(x), 7) for x in pivot[:3, k]] for k in range(3)], draws=draws)); nv += len(q); print(name, len(q), "vertices", [(d["name"], d["count"] // 3) for d in draws])


# the pane: outer face at half the resolution of the film
gl = D.objects["WS_GLASS"].data; gl.calc_loop_triangles(); nu, nz = 129, 73; P = np.empty(len(gl.vertices) * 3, np.float32); gl.vertices.foreach_get("co", P); P = P.reshape(-1, 3)[:nu * nz].reshape(nz, nu, 3)[::2, ::2]
uv = np.empty(len(gl.loops) * 2, np.float32); gl.uv_layers[0].data.foreach_get("uv", uv); vi = np.empty(len(gl.loops), np.int32); gl.loops.foreach_get("vertex_index", vi); UV = np.zeros((len(gl.vertices), 2), np.float32); UV[vi] = uv.reshape(-1, 2); UV = UV[:nu * nz].reshape(nz, nu, 2)[::2, ::2]
h, w_ = P.shape[:2]; N = geom.normal(UV[..., 0] * 2 - 1, UV[..., 1]); e = 1e-3; Tn = hp.ws(UV[..., 0] * 2 - 1 + e, UV[..., 1]) - hp.ws(UV[..., 0] * 2 - 1 - e, UV[..., 1]); Tn /= np.linalg.norm(Tn, axis=-1, keepdims=True); i, j = np.meshgrid(np.arange(w_ - 1), np.arange(h - 1)); a = (j * w_ + i).ravel()
tri = np.concatenate([np.stack([a, a + w_, a + w_ + 1], 1), np.stack([a, a + w_ + 1, a + 1], 1)]); add("WS_GLASS", "glass", dict(pos=P.reshape(-1, 3), nrm=N.reshape(-1, 3), tan=Tn.reshape(-1, 3), sign=np.ones(h * w_)), tri, UV.reshape(-1, 2), np.eye(4), None)
# the wiper
c = corners(me, "atlas"); f = lambda a, d, t=np.int32: (lambda x: (me.attributes[a].data.foreach_get("value", x), x)[1])(np.empty(len(d), t)); node, bead, src = f("node", me.polygons), f("bead", me.polygons), f("src", me.vertices)[c["vi"]]; A2 = c["uv"].copy(); A2[:, 1] = 1 - A2[:, 1]
for k, nm in enumerate(REST):
    m = node[c["poly"]] == k; t = c["tri"][m]; b = bead[c["poly"]][m] > 0; parts = [(nm, ~b)] + ([("water beads", b)] if b.any() else [])
    if nm == "WIPER_BLADE": s = src.copy(); s[np.unique(t[b])] = -1; add(nm, "opaque", c, t, A2, REST[nm], "WIPER_ARM", parts, s)
    else: add(nm, "opaque", c, t, A2, REST[nm], {"WIPER_HINGE": "WIPER_ARM"}.get(nm), parts)
# two shapes of the blade: offsets for bend = 1 (follows the curved glass) and lip = 1 (the rubber leans away from the motion)
first_v, sv, sn = MORPH; R = REST["WIPER_BLADE"][:3, :3]; mv = np.stack([np.where((sv >= 0)[:, None], keys[k][np.maximum(sv, 0)], 0) @ R.T for k in ("bend", "lip")]); scale = np.abs(mv).max((1, 2)) / 32000; shape = np.zeros((*mv.shape[:2], 4), np.int16); shape[..., :3] = np.round(mv / scale[:, None, None])
VB = np.concatenate(VB); IB = np.concatenate(IB).astype(np.uint32).ravel()
meta = dict(nodes=NODES, shapes=dict(node="WIPER_BLADE", names=["bend", "lip"], scale=[float(x) for x in scale], first=first_v, count=int(mv.shape[1])), ws=dict(uv="uv = ((u + 1) / 2, v) of the film's ws(u, v), v = 0 at the lower edge", u=[-1, 1], v=[0, 1]), rest="blade straight up, angle 0", atlas="wiper", prtScale=[1] * 24)
print("triangles", len(IB) // 3, "vertices", len(VB), "bytes", pack.write_pack(os.path.join(B, "glass.raw.pack"), meta, dict(vb=VB, ib=IB, shapes=shape), dict(vb="vertex", ib="index")))
