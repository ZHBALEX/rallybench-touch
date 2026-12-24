"""Shared helpers of the scripts that turn the outside of the film car into game data (out_*.py). Runs inside Blender.

Environment: FILM_DIR = folder of the film project (assets/car.blend ...), BUILD_DIR = folder for intermediate files.
Car space everywhere: X right, Y forward, Z up, origin on the ground midway between the axles."""
import math, os, sys, time
import numpy as np

sys.dont_write_bytecode = True
FILM, BUILD = os.environ["FILM_DIR"], os.path.join(os.environ["BUILD_DIR"], next((a[5:] for a in sys.argv if a.startswith("work=")), "car_out"))      # work=... : another working folder
sys.path.insert(0, os.path.join(FILM, "assets")); sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
os.makedirs(BUILD, exist_ok=True)
T0 = time.time()
log = lambda *a: print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)
path = lambda *p: os.path.join(BUILD, *p)
CORNERS = ("FL", "FR", "RL", "RR")


def args(**default):
    """key=value arguments after "--" on the command line, converted to the type of the default."""
    a = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []; o = dict(default)
    for q in a:
        if "=" in q: k, v = q.split("=", 1); d = default.get(k); o[k] = type(d)(float(v)) if isinstance(d, (int, float)) and not isinstance(d, bool) else (v == "1" if isinstance(d, bool) else v)
    return o


# ---------------------------------------------------------------- meshes <-> arrays
def get(coll, name, n, k, t=np.float32): a = np.empty(n * k, t); coll.foreach_get(name, a); return a.reshape(n, k) if k > 1 else a


def read_object(o):
    """One mesh object as triangles in car space. rest = coordinates in the object's own space: the film's materials put their noise there."""
    me = o.data; me.calc_loop_triangles(); n, m, l = len(me.vertices), len(me.loop_triangles), len(me.loops)
    if not m: return None
    co = get(me.vertices, "co", n, 3).astype(float); M = np.array(o.matrix_world); R = M[:3, :3]; tl = get(me.loop_triangles, "loops", m, 3, np.int32); tp = get(me.loop_triangles, "polygon_index", m, 1, np.int32)
    vi = get(me.loops, "vertex_index", l, 1, np.int32); cn = get(me.corner_normals, "vector", l, 3).astype(float) @ np.linalg.inv(R); cn /= np.linalg.norm(cn, axis=1, keepdims=True) + 1e-20; mi = get(me.polygons, "material_index", len(me.polygons), 1, np.int32)[tp]
    q = dict(V=co @ R.T + M[:3, 3], rest=co, T=vi[tl], CN=cn[tl], mi=mi, mats=[m_.name if m_ else None for m_ in me.materials], uv={u.name: get(u.uv, "vector", l, 2)[tl] for u in me.uv_layers})
    if np.linalg.det(R) < 0: q["T"] = q["T"][:, ::-1]; q["CN"] = q["CN"][:, ::-1]; q["uv"] = {k: v[:, ::-1] for k, v in q["uv"].items()}
    a = me.attributes.get("DEPTH"); q["depth"] = get(a.data, "value", n, 1) if a and a.domain == "POINT" else np.zeros(n, np.float32); return q


def build(name, V, T, CN=None, uv=None, mats=(), mi=None, point=None, col=None):
    """Triangle mesh object from arrays. uv: {layer: (m, 3, 2)}, point: {attribute: (n,) or (n, 3)}, CN: corner normals (m, 3, 3)."""
    import bpy
    me = bpy.data.meshes.new(name); V = np.asarray(V, np.float32); T = np.asarray(T, np.int32); m = len(T); me.vertices.add(len(V)); me.vertices.foreach_set("co", V.ravel()); me.loops.add(m * 3); me.loops.foreach_set("vertex_index", T.ravel()); me.polygons.add(m); me.polygons.foreach_set("loop_start", np.arange(0, m * 3, 3, dtype=np.int32))
    for q in mats: me.materials.append(q)
    if mi is not None: me.polygons.foreach_set("material_index", np.asarray(mi, np.int32))
    me.update(calc_edges=True)
    for k, a in (uv or {}).items(): me.uv_layers.new(name=k).uv.foreach_set("vector", np.asarray(a, np.float32).ravel())
    for k, a in (point or {}).items(): a = np.asarray(a, np.float32); s = me.attributes.new(k, "FLOAT_VECTOR" if a.ndim == 2 else "FLOAT", "POINT"); s.data.foreach_set("vector" if a.ndim == 2 else "value", a.ravel())
    me.polygons.foreach_set("use_smooth", np.ones(m, bool))
    if CN is not None: me.normals_split_custom_set(np.asarray(CN, np.float32).reshape(-1, 3))
    o = bpy.data.objects.new(name, me); (col or bpy.context.scene.collection).objects.link(o); return o


# ---------------------------------------------------------------- Cycles
def cycles(samples=16, bounces=4):
    import bpy, rk
    s = bpy.context.scene; dev = rk.gpu(s); c = s.cycles; c.samples = samples; c.use_adaptive_sampling = False; c.use_denoising = False; c.max_bounces = bounces; c.diffuse_bounces = bounces; c.glossy_bounces = min(bounces, 4); c.transmission_bounces = 8; c.transparent_max_bounces = 16
    c.sample_clamp_indirect = 0; c.sample_clamp_direct = 0; c.caustics_reflective = c.caustics_refractive = False; c.use_light_tree = False; s.render.use_persistent_data = False; s.render.bake.use_clear = True
    if "dev=cpu" in sys.argv: c.device = "CPU"; dev = "CPU"
    return dev


def image(name, size, alpha=False):
    """Float picture for a bake. It starts at -1, so that texels nobody bakes can be told apart (Blender's alpha is 1 everywhere)."""
    import bpy
    w, h = size if hasattr(size, "__len__") else (size, size); im = bpy.data.images.new(name, w, h, alpha=alpha, float_buffer=True, is_data=True); im.pixels.foreach_set(np.full(w * h * 4, -1, np.float32)); im.update(); return im


def pixels(im):
    """(h, w, 4) float32, row 0 at the top, A = 1 where something was baked."""
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(im.size[1], im.size[0], 4)[::-1].copy(); k = a[..., 0] >= 0; a[~k] = 0; a[..., 3] = k; return a


def bake(ob, im, kind="EMIT", samples=None, margin=0, passes=None, clear=False, view=None):
    """Bake the materials of one object into an image; every material gets the image as its active texture node. The active uv layer decides where."""
    import bpy
    s = bpy.context.scene
    if samples: s.cycles.samples = samples
    for m in {q for q in ob.data.materials if q}:
        m.use_nodes = True; nt = m.node_tree; n = nt.nodes.get("BAKE_TARGET") or nt.nodes.new("ShaderNodeTexImage"); n.name = "BAKE_TARGET"; n.image = im; nt.nodes.active = n
        for q in nt.nodes: q.select = q == n
    bpy.context.view_layer.update()
    for q in bpy.context.view_layer.objects:
        if q: q.select_set(q == ob)
    bpy.context.view_layer.objects.active = ob; k = dict(type=kind, margin=margin, use_clear=clear, use_selected_to_active=False)
    if passes: k["pass_filter"] = passes
    if view: s.render.bake.view_from = view
    bpy.ops.object.bake(**k)


def uv_active(ob, name): u = ob.data.uv_layers[name]; ob.data.uv_layers.active = u; u.active_render = True


def flat_material(name="FLAT", fn=None):
    """Emission material; fn(nodes, links) -> colour socket."""
    import bpy
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); o, e = nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeEmission"); nt.links.new(e.outputs[0], o.inputs[0])
    if fn: nt.links.new(fn(nt.nodes, nt.links), e.inputs[0])
    m.cycles.emission_sampling = "NONE"; return m


# ---------------------------------------------------------------- pictures
def save_exr(p, a):
    import OpenImageIO as oi
    a = np.ascontiguousarray(np.asarray(a, np.float32)); a = a[..., None] if a.ndim == 2 else a; s = oi.ImageSpec(a.shape[1], a.shape[0], a.shape[2], "half"); s.attribute("compression", "zip"); o = oi.ImageOutput.create(p); o.open(p, s); o.write_image(a); o.close()


def load_img(p):
    import OpenImageIO as oi
    b = oi.ImageBuf(p); return b.get_pixels(oi.FLOAT)


# ---------------------------------------------------------------- the film's scene
def open_car():
    import bpy
    bpy.ops.wm.open_mainfile(filepath=os.path.join(FILM, "assets", "car.blend")); return bpy.context.scene


def interior(driver=True):
    """Cabin and driver of the film behind the skin of the car (as light blockers), fitted under the panels exactly as in the film. Returns their mesh objects."""
    import bpy, rig, car_rig
    out = []
    for fn in ("cabin.blend",) + (("driver.blend",) if driver else ()):
        c = rig.append(fn)
        if c: out += [o for o in c.all_objects if o.type == "MESH" and not o.hide_render and not o.name.startswith(("SEAT_L_RAILS", "SEAT_R_RAILS"))]
    bpy.context.view_layer.update(); car_rig.fit_cabin(); bpy.context.view_layer.update(); return out


# parts that never reach the game as geometry: what stands behind the coloured lenses is baked into them. The bowls and bulbs of the head and spot lamps stay, their lenses are clear glass
LAMP_INSIDE = ("TAIL_CHAMBER", "TAIL_WALL", "TAIL_BULB", "CORNER_TRAY", "CORNER_WALL", "CORNER_BULB", "REAR_FOG_REFL")
BOWL = ("HEAD_REFLECTOR", "HEAD_BULB", "HEAD_PARK", "AUX_REFLECTOR", "AUX_BULB")
GLASS = ("GLASS_",)
CLEAR_LENS = ("HEAD_LENS", "AUX_LENS")
LENS = ("TAIL_RED", "TAIL_AMBER", "TAIL_REVERSE", "CORNER_LENS", "REAR_FOG_LENS", "PLATE_LAMP_GLASS")
base_name = lambda n: n.split(".")[0]


def node_of(name, parent):
    """Name of the game node that an object of the film belongs to."""
    p, n = parent or "", base_name(name)
    for c in CORNERS:
        if p == "SPIN_" + c: return "hub_" + c.lower() if n.startswith("DISC") else "wheel_" + c.lower()
        if p == "HUB_" + c: return "hub_" + c.lower()
        if p == "SHAFT_" + c or n == "SHAFTSPIN_" + c or n in ("ARM_" + c, "ROD_" + c, "TIE_" + c): return "arm_" + c.lower()
        if n in ("STRUT_LO_" + c, "STRUT_HI_" + c, "SPRING_" + c): return "strut_" + c.lower()
    return "body"


# ---------------------------------------------------------------- small geometry tools (numpy only)
def components(n, a, b):
    """Connected components of a graph with n nodes and edges a-b: smallest node number of the component for every node."""
    l = np.arange(n)
    while True:
        m, l0 = np.minimum(l[a], l[b]), l.copy(); np.minimum.at(l, l0[a], m); np.minimum.at(l, l0[b], m)
        while True:
            q = l[l]
            if (q == l).all(): break
            l = q
        if (l == l0).all(): return l


def tri_pairs(T):
    """Pairs of triangles that share an edge: (i, j, edge vertices a, b)."""
    m = len(T); e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]).astype(np.int64); t = np.tile(np.arange(m), 3); lo, hi = e.min(1), e.max(1); k = lo * (int(T.max()) + 1) + hi
    o = np.argsort(k, kind="stable"); k, t, lo, hi = k[o], t[o], lo[o], hi[o]; s = np.nonzero(k[1:] == k[:-1])[0]; return t[s], t[s + 1], lo[s], hi[s]


def tri_area(P): return np.linalg.norm(np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]), axis=1) / 2


def raster(P, w, h, chunk=6000000, grow=0.0):
    """Pixels (centres at +.5) inside the triangles P (m, 3, 2), in pixels, y down. Yields (triangle, x, y, barycentric b1, b2)."""
    P = np.asarray(P, float); lo = np.maximum(np.ceil(P.min(1) - .5 - grow), 0).astype(np.int64); hi = np.minimum(np.floor(P.max(1) - .5 + grow), [w - 1, h - 1]).astype(np.int64); s = np.maximum(hi - lo + 1, 0); n = s[:, 0] * s[:, 1]
    a, e1, e2 = P[:, 0], P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]; d = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]; ok = (n > 0) & (np.abs(d) > 1e-12); ids = np.nonzero(ok)[0]; cs = np.cumsum(n[ids]); i0 = 0
    eps = grow * np.maximum(np.linalg.norm(e1, axis=1), np.linalg.norm(e2, axis=1)) / np.maximum(np.abs(d), 1e-12) if grow else None
    while i0 < len(ids):
        i1 = max(i0 + 1, int(np.searchsorted(cs, (cs[i0 - 1] if i0 else 0) + chunk))); q = ids[i0:i1]; i0 = i1; k = n[q]; t = np.repeat(q, k); r = np.arange(len(t)) - np.repeat(np.cumsum(k) - k, k)
        x, y = lo[t, 0] + r % s[t, 0], lo[t, 1] + r // s[t, 0]; px, py = x + .5 - a[t, 0], y + .5 - a[t, 1]; b1 = (px * e2[t, 1] - py * e2[t, 0]) / d[t]; b2 = (py * e1[t, 0] - px * e1[t, 1]) / d[t]
        g = eps[t] if grow else 1e-9; m = (b1 >= -g) & (b2 >= -g) & (b1 + b2 <= 1 + g); yield t[m], x[m], y[m], b1[m], b2[m]


def stretch(P, U):
    """Singular values (large, small) of the map 3D -> uv for every triangle, and the signed uv area."""
    e1, e2 = P[:, 1] - P[:, 0], P[:, 2] - P[:, 0]; l = np.linalg.norm(e1, axis=1) + 1e-20; x = e1 / l[:, None]; a = (e2 * x).sum(1); b = np.linalg.norm(e2 - x * a[:, None], axis=1) + 1e-12
    u1, u2 = U[:, 1] - U[:, 0], U[:, 2] - U[:, 0]; Jx = u1 / l[:, None]; Jy = (u2 - Jx * a[:, None]) / b[:, None]; E, G, F = (Jx ** 2).sum(1), (Jy ** 2).sum(1), (Jx * Jy).sum(1)
    q = np.sqrt(np.maximum((E - G) ** 2 + 4 * F ** 2, 0)); return np.sqrt((E + G + q) / 2), np.sqrt(np.maximum((E + G - q) / 2, 0)), (u1[:, 0] * u2[:, 1] - u1[:, 1] * u2[:, 0]) / 2


# ---------------------------------------------------------------- reading the film's materials
class Mat:
    """A film material whose inputs can be shown as emission. rest=True: noise coordinates come from the point attribute "rest" (joined meshes) instead of the object space."""

    def __init__(self, m, rest=True):
        self.m, self.nt = m, m.node_tree; N = self.nt.nodes; self.b = next((n for n in N if n.type == "BSDF_PRINCIPLED"), None); self.out = next(n for n in N if n.type == "OUTPUT_MATERIAL"); self.surface = self.out.inputs[0].links[0].from_socket if self.out.inputs[0].links else None
        self.diffuse = next((n for n in N if n.type == "BSDF_DIFFUSE"), None); self.dirt = next((n.inputs[0].links[0].from_socket for n in N if n.type == "MIX_SHADER" and self.diffuse and any(l.to_node == n for l in self.diffuse.outputs[0].links)), None)
        if rest:
            for l in [l for l in self.nt.links if l.from_node.type == "TEX_COORD" and l.from_socket.name == "Object"]: a = N.get("REST") or N.new("ShaderNodeAttribute"); a.name = "REST"; a.attribute_name = "rest"; self.nt.links.new(a.outputs["Vector"], l.to_socket)
        self.em = N.new("ShaderNodeEmission"); self.geo = N.new("ShaderNodeNewGeometry"); m.cycles.emission_sampling = "NONE"

    def val(self, name):
        s = self.b.inputs[name]
        if s.links: return s.links[0].from_socket
        return None if s.type == "VECTOR" else (tuple(s.default_value)[:3] if s.type == "RGBA" else float(s.default_value))

    def normal(self): return (self.val("Coat Normal") if self.val("Coat Weight") != 0 else None) or self.val("Normal") or self.geo.outputs["Normal"]

    def show(self, v):
        """v: socket, number, colour or a list of three sockets / numbers."""
        N, L = self.nt.nodes, self.nt.links
        for l in list(self.em.inputs[0].links): L.remove(l)
        if isinstance(v, list):
            c = N.get("SHOW3") or N.new("ShaderNodeCombineColor"); c.name = "SHOW3"
            for i, q in enumerate(v):
                for l in list(c.inputs[i].links): L.remove(l)
                if hasattr(q, "links"): L.new(q, c.inputs[i])
                else: c.inputs[i].default_value = float(q)
            v = c.outputs[0]
        if hasattr(v, "links"): L.new(v, self.em.inputs[0])
        else: self.em.inputs[0].default_value = (*(v if isinstance(v, tuple) else (v,) * 3), 1)
        L.new(self.em.outputs[0], self.out.inputs[0])

    def show_normal(self):
        N, L = self.nt.nodes, self.nt.links; a = N.get("NRM01") or N.new("ShaderNodeVectorMath"); a.name = "NRM01"; a.operation = "MULTIPLY_ADD"; L.new(self.normal(), a.inputs[0]); a.inputs[1].default_value = (.5,) * 3; a.inputs[2].default_value = (.5,) * 3; self.show(a.outputs[0])

    def restore(self): self.nt.links.new(self.surface, self.out.inputs[0])


def view_channels(m, what):
    """Switches a Mat to one of the baked quantities."""
    n = m.m.name; glass, lens = n == "CAR_GLASS", n.startswith("CAR_LENS")
    if what == "base": m.show(tuple(m.diffuse.inputs[0].default_value)[:3] if (glass or lens) and m.diffuse else m.val("Base Color"))                                 # glass: colour of the dirt on it
    if what == "orm": m.show([0.0 if glass else 1.0 if lens else m.val("Coat Weight"), .03 if glass or lens else m.val("Roughness"), 0.0 if glass or lens else m.val("Metallic")])
    if what == "cov": m.show([m.dirt if glass or lens else m.val("Alpha"), .03 if glass or lens else m.val("Coat Roughness"), 0.0])                             # coverage (panes, stickers, dirt on lenses), roughness of the clear coat
    if what == "nrm": m.show_normal()
