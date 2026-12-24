"""The whole stage of the film in one Blender scene, without car, sun, rain and litter on the road, ready for light baking; and the bake itself. Imported by the bake scripts, runs inside Blender only.

The film builds pieces of 360 m. Here all 1604 m (494,000 plants) stand together, about 6 GB of video memory: no joints between pieces, and hairpins see the wood on their other leg."""
import os, sys, time
FILM = os.environ["FILM_DIR"]; OUT = os.path.join(os.environ["BUILD_DIR"], "light"); sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(FILM, "assets"))
_argv = sys.argv; sys.argv = [a for a in sys.argv if "=" not in a]                                 # the film's modules read options from the command line too
import bpy, numpy as np, rk, route as R, env_scene as E, side_plan as PL
sys.argv = _argv; os.makedirs(OUT, exist_ok=True); T0 = time.time(); log = lambda *a: print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


def options(): return dict(a.split("=", 1) for a in sys.argv[sys.argv.index("--") + 1:] if "=" in a) if "--" in sys.argv else {}


def build(s0=0.0, s1=R.L, plants=True, props=True, coarse=1, world=True):
    """coarse as in the film's cockpit shot: 1 = no trees of the finest kind."""
    S = rk.reset(); S["shot"] = "hero"                                                               # colours of ground and plants as in the cockpit shot (side_plan.LIFT)
    if world: E.sky()
    C = rk.collection("ENV"); E.build_road(s0, s1, col=C, litter=False); log("road"); E.build_terrain(s0, s1, col=C); log("terrain")
    if props: import props as Q; Q.build(s0, s1, C); log("props")
    if plants: import veg_lib; E.build_scatter(s0, s1, veg_lib.load(), col=C, coarse=coarse); log("plants")
    import diet; diet.diet("hero", True); return S


def cycles(spp, bounces=4, nee=True):
    """Light paths as in the film (shot.quality), one diffuse bounce more, no clamping. Option cpu=1 on the command line: without the graphics card."""
    s = bpy.context.scene; c = s.cycles; cpu = "cpu" in options(); s.render.engine = "CYCLES"; print("device", "processor" if cpu else rk.gpu(s)); c.device = "CPU" if cpu else c.device; c.samples = spp; c.use_adaptive_sampling = False; c.use_denoising = False; c.max_bounces = 9; c.diffuse_bounces = bounces; c.glossy_bounces = 4; c.transmission_bounces = 8; c.transparent_max_bounces = 24; c.sample_clamp_direct = c.sample_clamp_indirect = 0; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = .6; c.use_light_tree = False
    for m in bpy.data.materials: m.cycles.emission_sampling = "NONE"
    s.world.cycles.sampling_method = "MANUAL" if nee else "NONE"; s.world.cycles.sample_map_resolution = 1024; s.render.use_persistent_data = True


def hide(o):
    """Only baked, in nobody's way. Rays out of fog volumes may see it (there are none here): Cycles leaves out objects that no ray at all can see, and then the bake is black."""
    for k in ("camera", "diffuse", "glossy", "transmission", "shadow"): setattr(o, "visible_" + k, False)
    o.visible_volume_scatter = True


def white():
    """White surface with the picture that takes the result."""
    m = bpy.data.materials.new("PROBE"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); b, o, t = nt.nodes.new("ShaderNodeBsdfDiffuse"), nt.nodes.new("ShaderNodeOutputMaterial"), nt.nodes.new("ShaderNodeTexImage"); b.inputs[0].default_value = (1, 1, 1, 1); nt.links.new(b.outputs[0], o.inputs[0]); nt.nodes.active = t; m.cycles.emission_sampling = "NONE"; return m, t


def bake(o, w, h, near=0.0, parts={"DIRECT", "INDIRECT"}):
    """Irradiance / pi on object o (material from white(), uv map in place) as (h, w, 3), row 0 = v near 0. near > 0: instead of light the share of directions (cosine weighted) that are free for this many metres."""
    t = next(n for n in o.data.materials[0].node_tree.nodes if n.type == "TEX_IMAGE"); im = bpy.data.images.new("BAKE", w, h, alpha=False, float_buffer=True, is_data=True); t.image = im
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o; k = time.time()
    if near: bpy.context.scene.world.light_settings.distance = near
    bpy.ops.object.bake(**(dict(type="AO") if near else dict(type="DIFFUSE", pass_filter=set(parts))), margin=0, use_clear=True, target="IMAGE_TEXTURES", save_mode="INTERNAL")
    a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); t.image = None; bpy.data.images.remove(im); log(f"baked {w} x {h} in {time.time() - k:.1f} s"); return a.reshape(h, w, 4)[..., :3]


def triangles(C, U, w, h):
    """Object of loose triangles: corners C (n, 3, 3) in the world and U (n, 3, 2) in pixels of a w x h picture (texel i has its centre at i + .5)."""
    n = len(C); me = bpy.data.meshes.new("PROBES"); me.vertices.add(3 * n); me.vertices.foreach_set("co", np.asarray(C, np.float32).ravel()); me.loops.add(3 * n); me.loops.foreach_set("vertex_index", np.arange(3 * n, dtype=np.int32)); me.polygons.add(n); me.polygons.foreach_set("loop_start", np.arange(0, 3 * n, 3, dtype=np.int32)); me.update(calc_edges=False)
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", (np.asarray(U) / (w, h)).astype(np.float32).ravel()); m, _ = white(); me.materials.append(m); o = bpy.data.objects.new("PROBES", me); bpy.context.scene.collection.objects.link(o); hide(o); return o


def probes(P, N, size=.02, width=4096):
    """One small triangle per probe: position P (n, 3), direction N (n, 3), size = distance of the corners in metres, (n,) or number. Every triangle owns one texel. Returns the object and the size of the picture."""
    n = len(P); P, N = np.asarray(P, np.float64), np.asarray(N, np.float64); h = -(-n // width); size = np.broadcast_to(np.asarray(size, np.float64), n)[:, None]
    a = np.where(np.abs(N[:, 2:]) < .9, [[0, 0, 1.0]], [[1.0, 0, 0]]); X = np.cross(a, N); X /= np.linalg.norm(X, axis=1, keepdims=True); Y = np.cross(N, X); c = np.array([(-1.0, -.5), (1.0, -.5), (0.0, 1.0)]); i = np.arange(n)
    return triangles(np.stack([P + (X * x + Y * y) * size for x, y in c], 1), np.stack([i % width + .5, i // width + .5], 1)[:, None] + c[None] * .49, width, h), width, h


def remove(o): me = o.data; bpy.data.objects.remove(o); bpy.data.meshes.remove(me)


# ---------------------------------------------------------------- height of the ground
class Ground:
    """Height of the surface that is drawn, as numpy tables: road mesh and fine verge mesh over (s, d) up to |d| = 13.2 m, the regular grids of the land further out over world xy."""
    DS, DD, D = .125, .0625, 13.25

    def __init__(g):
        o = bpy.data.objects["ROAD"]; n = len(o.data.vertices); v = np.empty(n * 3, np.float32); o.data.vertices.foreach_get("co", v); a = np.empty(n * 3, np.float32); o.data.attributes["rd"].data.foreach_get("vector", a); v, a = v.reshape(-1, 3), a.reshape(-1, 3)
        k = int(np.argmax(a[:, 1] > a[0, 1] + 1e-6)); rs, rd, rz = a[::k, 1], a[:, 0].reshape(-1, k), v[:, 2].reshape(-1, k)
        g.s = np.arange(0, R.L + 1e-6, g.DS); g.d = np.arange(-g.D, g.D + 1e-6, g.DD); g.z = np.full((len(g.s), len(g.d)), -99.0, np.float32); i = np.clip(np.searchsorted(rs, g.s) - 1, 0, len(rs) - 2); f = np.clip((g.s - rs[i]) / (rs[i + 1] - rs[i]), 0, 1)
        for y in range(len(g.s)): z0, z1 = (np.interp(g.d, rd[j], rz[j], left=-99, right=-99) for j in (i[y], i[y] + 1)); g.z[y] = np.where(np.minimum(z0, z1) > -98, z0 * (1 - f[y]) + z1 * f[y], -99)
        g.road = g.z > -98
        q = np.load(os.path.join(E.SIM, "env_verge.npz")); half = len(q["v"]) // 2; d = np.abs(q["d"][:half]); k = int(np.argmax(np.diff(d) < 0)) + 1; vd, z = d[:k].astype(np.float64), q["v"][:, 2].reshape(2, -1, k); vs = np.arange(z.shape[1]) * .14; vs[-1] = min(vs[-1], R.L)
        y = np.clip(g.s / .14, 0, z.shape[1] - 1.001); i = y.astype(int); f = (y - i)[:, None]
        for side, cols in ((0, np.nonzero(g.d <= -vd[0])[0]), (1, np.nonzero(g.d >= vd[0])[0])):
            x = np.interp(np.abs(g.d[cols]), vd, np.arange(k)); j = np.minimum(x.astype(int), k - 2); u = x - j; Z = z[side]; a = Z[i] * (1 - f) + Z[i + 1] * f; g.z[:, cols] = np.maximum(g.z[:, cols], a[:, j] * (1 - u) + a[:, j + 1] * u)
        g.mid, g.far = (g.lattice(b, st) for b, st in (("mid", .55), ("far", 2.6))); log("ground table", g.z.shape, "lowest", g.z.min())

    @staticmethod
    def lattice(b, st):
        v = np.load(os.path.join(E.SIM, f"env_{b}.npz"))["v"].astype(np.float64); o = v[:, :2].min(0); i = np.round((v[:, :2] - o) / st).astype(int); a = np.full(i.max(0) + 2, np.nan, np.float32); a[i[:, 0], i[:, 1]] = v[:, 2]; return o, st, a

    @staticmethod
    def bilinear(a, x, y): i, j = np.clip(x.astype(int), 0, a.shape[0] - 2), np.clip(y.astype(int), 0, a.shape[1] - 2); u, v = np.clip(x - i, 0, 1), np.clip(y - j, 0, 1); return (a[i, j] * (1 - v) + a[i, j + 1] * v) * (1 - u) + (a[i + 1, j] * (1 - v) + a[i + 1, j + 1] * v) * u

    def __call__(g, s, d, xy):
        z = np.full(len(s), np.nan)
        for o, st, a in (g.far, g.mid): x = (xy - o) / st; q = (x[:, 0] >= 0) & (x[:, 1] >= 0) & (x[:, 0] < a.shape[0] - 1) & (x[:, 1] < a.shape[1] - 1); h = np.full(len(s), np.nan); h[q] = g.bilinear(a, x[q, 0], x[q, 1]); z = np.where(np.isfinite(h), h, z)
        m = np.abs(d) < g.D - .1; z[m] = g.bilinear(g.z, s[m] / g.DS, (d[m] + g.D) / g.DD); return z


def project(xy, step=2.0):
    """(s, signed d) of points: the nearest place of the centre line, as env_build.sd. Points are sorted into squares so that only near stretches of the line are searched."""
    S = R.S; C = np.stack([R.X, R.Y], 1); k = 16; Q = C[::k]; out = np.empty(len(xy), np.int64)
    for a in range(0, len(xy), 20000):
        p = xy[a:a + 20000]; i = ((p[:, None] - Q[None]) ** 2).sum(-1).argmin(1) * k; w = np.arange(-k, k + 1); j = np.clip(i[:, None] + w[None], 0, len(C) - 1); out[a:a + 20000] = j[np.arange(len(p)), ((p[:, None] - C[j]) ** 2).sum(-1).argmin(1)]
    t, r, v = R.ahead(S[out]), R.right(S[out]), xy - C[out]; return np.clip(S[out] + (v * t).sum(1), 0, R.L), np.where((v * r).sum(1) >= 0, 1, -1) * np.linalg.norm(v, axis=1)
