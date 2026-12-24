"""How much of the sun's disc can be seen from every place of the stage (Blender, graphics card).

Trees and sun stand still, so this is computed once, with all trees of the film in place and a sun of the right size. Thin sheets of a white material lie at 28 heights above the ground; they throw no shadow, their normals
look at the sun, and Cycles bakes the direct light on them: 1 = the whole disc is free, 0 = shadow. Every layer is the mean of several sheets, so a value stands for its cell and not for a point.
   ... --python pipeline/sun/bake.py -- sun=hero|final|both part=volume,ground,wide [spp=16] [ground=256] [tag=final]     -> BUILD_DIR/sun/<tag>_<sun>_<part>.npz: v uint16 (layers, a, u) = visibility x 65535, z (height of the ground), box, n (rays per value)
spp = rays per texel of a sheet, ground = rays per texel of the fine map. A quick look: spp=4 ground=16 tag=quick.
"""
import math, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [HERE, os.path.join(HERE, "..", "light")]; sys.dont_write_bytecode = True
import stage_scene as T, bpy, numpy as np
from stage_scene import R, log
from frame import *
OUT = os.path.join(os.environ["BUILD_DIR"], "sun"); os.makedirs(OUT, exist_ok=True)
SUB = (-1 / 3, 0, 1 / 3)                                                                                  # sheets per layer, in layers


def lamp(f):
    l = bpy.data.lights.get("BAKESUN") or bpy.data.lights.new("BAKESUN", "SUN"); l.energy = math.pi; l.color = (1, 1, 1); l.angle = math.radians(SIZE); o = bpy.data.objects.get("BAKESUN")
    if o is None: o = bpy.data.objects.new("BAKESUN", l); bpy.context.scene.collection.objects.link(o)
    import mathutils; o.rotation_euler = mathutils.Vector(f.dir).to_track_quat("Z", "Y").to_euler()


def settings(spp):
    s = bpy.context.scene; print("device", T.rk.gpu(s)); c = s.cycles; c.samples = spp; c.use_adaptive_sampling = False; c.use_denoising = False; c.max_bounces = c.diffuse_bounces = c.glossy_bounces = c.transmission_bounces = 0; c.transparent_max_bounces = 24          # as in the film: leaves are cut out of cards
    c.sample_clamp_direct = c.sample_clamp_indirect = 0; c.use_light_tree = False; c.light_sampling_threshold = 0; c.pixel_filter_type = "BOX"; s.render.use_persistent_data = True
    for m in bpy.data.materials: m.cycles.emission_sampling = "NONE"
    if s.world is None: s.world = bpy.data.worlds.new("NONE")
    s.world.use_nodes = True
    for n in s.world.node_tree.nodes:
        if n.type == "BACKGROUND": n.inputs[1].default_value = 0
    s.world.cycles.sampling_method = "NONE"


def material():
    """White on both sides. The sheets carry normals that look at the sun (attribute custom_normal), so the light does not depend on how a sheet lies; where one is seen from its back Cycles turns the normal round, then the translucent half answers.
    (A constant normal in the node tree does not work: Cycles folds constants and then takes the normal of the mesh.)"""
    m = bpy.data.materials.new("SHEET"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); n = nt.nodes.new; b, c, s, o, t = n("ShaderNodeBsdfDiffuse"), n("ShaderNodeBsdfTranslucent"), n("ShaderNodeAddShader"), n("ShaderNodeOutputMaterial"), n("ShaderNodeTexImage")
    b.inputs[0].default_value = c.inputs[0].default_value = (1, 1, 1, 1); nt.links.new(b.outputs[0], s.inputs[0]); nt.links.new(c.outputs[0], s.inputs[1]); nt.links.new(s.outputs[0], o.inputs[0]); nt.nodes.active = t; m.cycles.emission_sampling = "NONE"; return m, t


def sheets(f, list_, w, h, mat):
    """One object of many sheets: (u nodes, a nodes, z (na, nu), pixel box x0 y0 x1 y1) in a picture of w x h."""
    V, F, U, n = [], [], [], 0
    for u, a, z, (x0, y0, x1, y1) in list_:
        nu, na = len(u), len(a); A, B = np.meshgrid(a, u, indexing="ij"); V.append(np.concatenate([f.xy(B, A), z[..., None]], -1).reshape(-1, 3).astype(np.float32)); i = (np.arange(na - 1)[:, None] * nu + np.arange(nu - 1)[None]).ravel() + n
        F.append(np.stack([i, i + 1, i + nu + 1, i + nu], 1).astype(np.int32)); X = x0 + (B - u[0]) / (u[-1] - u[0]) * (x1 - x0); Y = y0 + (A - a[0]) / (a[-1] - a[0]) * (y1 - y0); U.append(np.stack([X / w, Y / h], -1).reshape(-1, 2)[F[-1] - n].astype(np.float32)); n += nu * na
    V, F, U = np.concatenate(V), np.concatenate(F), np.concatenate(U); me = bpy.data.meshes.new("SHEETS"); me.vertices.add(len(V)); me.vertices.foreach_set("co", V.ravel()); me.loops.add(F.size); me.loops.foreach_set("vertex_index", F.ravel()); me.polygons.add(len(F)); me.polygons.foreach_set("loop_start", np.arange(0, F.size, 4, dtype=np.int32)); me.update(calc_edges=False)
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", U.ravel()); me.polygons.foreach_set("use_smooth", np.ones(len(F), bool)); me.attributes.new("custom_normal", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", np.tile(np.asarray(f.dir, np.float32), len(V)))
    me.materials.append(mat); o = bpy.data.objects.new("SHEETS", me); bpy.context.scene.collection.objects.link(o); T.hide(o); o.cycles.shadow_terminator_offset = o.cycles.shadow_terminator_geometry_offset = 0; return o


def bake(o, tex, w, h):
    im = bpy.data.images.new("BAKE", w, h, alpha=False, float_buffer=True, is_data=True); tex.image = im; bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o; k = time.time()
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT"}, margin=0, use_clear=True, target="IMAGE_TEXTURES", save_mode="INTERNAL"); a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); tex.image = None; bpy.data.images.remove(im); log(f"baked {w} x {h} in {time.time() - k:.1f} s"); return a.reshape(h, w, 4)[..., 0] * 2                                       # Cycles divides by the colour of both halves together


class Land:
    """Height of the ground on a regular grid of a box, metres. top = highest place nearby, smooth = what the game knows (1 m grid)."""
    def __init__(l, g, f, u, a, step):
        l.u, l.a, l.step = u, a, step; U, A = np.arange(u[0], u[1] + step / 2, step), np.arange(a[0], a[1] + step / 2, step); B, C = np.meshgrid(U, A); xy = f.xy(B, C).reshape(-1, 2); s, d = T.project(xy); z = g(s, d, xy); z[np.abs(d) > REACH + 40] = np.nan; z = z.reshape(B.shape)
        bad = ~np.isfinite(z); l.bad = bad
        if bad.any():                                                                                     # outside of the land: height of the nearest place that has one
            m = np.where(bad, 0, z); w = (~bad).astype(float); out = z.copy()
            for r in (1, 2, 4, 8, 16, 32, 64, 128, 256):
                m2, w2 = blur(m, r), blur(w, r); k = ~np.isfinite(out) & (w2 > 1e-4); out[k] = m2[k] / w2[k]
            z = np.where(np.isfinite(out), out, np.nanmean(z))
        l.z, l.U, l.A = z, U, A

    def at(l, z, u, a):
        x, y = np.clip((u - l.u[0]) / l.step, 0, z.shape[1] - 1.001), np.clip((a - l.a[0]) / l.step, 0, z.shape[0] - 1.001); i, j = y.astype(int), x.astype(int); v, w = (y - i)[:, None], (x - j)[None]
        return (z[np.ix_(i, j)] * (1 - w) + z[np.ix_(i, j + 1)] * w) * (1 - v) + (z[np.ix_(i + 1, j)] * (1 - w) + z[np.ix_(i + 1, j + 1)] * w) * v


def blur(z, r):
    """Mean over 2 r + 1 texels in both directions."""
    for ax in (0, 1):
        q = np.pad(z, [(r + 1, r) if k == ax else (0, 0) for k in (0, 1)], mode="edge"); c = np.cumsum(q, ax); n = 2 * r + 1; z = (np.take(c, np.arange(n, c.shape[ax]), ax) - np.take(c, np.arange(0, c.shape[ax] - n), ax)) / n
    return z


def highest(z, r):
    out = z.copy(); p = np.pad(z, r, mode="edge")
    for i in range(2 * r + 1):
        for j in range(2 * r + 1): out = np.maximum(out, p[i:i + z.shape[0], j:j + z.shape[1]])
    return out


def smooth(l, cell):
    """The height that the game subtracts: soft, on a grid of `cell` metres (nodes at the box corner + (i + .5) cell, as texels lie)."""
    r = max(1, int(round(cell * .4 / l.step))); z = blur(blur(l.z, r), r); U, A = np.arange(l.u[0] + cell / 2, l.u[1], cell), np.arange(l.a[0] + cell / 2, l.a[1], cell); return U, A, l.at(z, U, A)


def interp(U, A, z, u, a):
    """Bilinear like a texture with clamped borders."""
    x, y = np.clip((u - U[0]) / (U[1] - U[0]), 0, len(U) - 1.001), np.clip((a - A[0]) / (A[1] - A[0]), 0, len(A) - 1.001); i, j = y.astype(int), x.astype(int); v, w = (y - i)[:, None], (x - j)[None]
    return (z[np.ix_(i, j)] * (1 - w) + z[np.ix_(i, j + 1)] * w) * (1 - v) + (z[np.ix_(i + 1, j)] * (1 - w) + z[np.ix_(i + 1, j + 1)] * w) * v


def volume(f, g, u, a, cell, over, grid, land_step, cell_z, spp, limit=2.5e7):
    """over = texels of the bake per cell along a; grid = width of the sheet's meshes for low and high layers."""
    nu, na = int(round((u[1] - u[0]) / cell[0])), int(round((a[1] - a[0]) / cell[1])); w, h = nu, na * over; l = Land(g, f, u, a, land_step); top = highest(l.z, max(1, int(round(.3 / land_step)))); Z = smooth(l, cell_z); log("land", l.z.shape, "outside", float(l.bad.mean()))
    v = np.zeros((LAYERS, na, nu), np.float32); mat, tex = material(); per = max(1, int(limit // (w * h))); jobs = [(k, d) for k in range(LAYERS) for d in SUB]; settings(spp)
    for q in range(0, len(jobs), per):
        part, L = jobs[q:q + per], []; cols = max(1, min(len(part), round((len(part) * h / w) ** .5))); rows = -(-len(part) // cols)
        for i, (k, d) in enumerate(part):
            hh = float(height(max(k + d, 0))); st = grid[0] if hh < 1.6 else grid[1]; un, an = np.linspace(u[0], u[1], int(round((u[1] - u[0]) / st)) + 1), np.linspace(a[0], a[1], int(round((a[1] - a[0]) / st)) + 1); z = interp(*Z[:2], Z[2], un, an) + hh
            if hh < 1.6: z = np.maximum(z, l.at(top, un, an) + .03)
            x0, y0 = (i % cols) * w, (i // cols) * h; L.append((un, an, z, (x0, y0, x0 + w, y0 + h)))
        o = sheets(f, L, cols * w, rows * h, mat); log("sheets", q, len(part), len(o.data.vertices)); b = bake(o, tex, cols * w, rows * h); T.remove(o)
        for i, (k, d) in enumerate(part): x0, y0 = (i % cols) * w, (i // cols) * h; v[k] += b[y0:y0 + h, x0:x0 + w].reshape(na, over, nu).mean(1) / len(SUB)
    return v, Z[2]


def ground(f, g, u, a, spp):
    """Fine map just above road and land."""
    w, h = int(round((u[1] - u[0]) / GROUND[0])), int(round((a[1] - a[0]) / GROUND[1])); l = Land(g, f, u, a, .25); mat, tex = material(); settings(spp); n = 2; v = np.zeros((h, w), np.float32)
    for q in range(n):
        y0, y1 = h * q // n, h * (q + 1) // n; aa = (a[0] + y0 * GROUND[1], a[0] + y1 * GROUND[1]); un, an = np.arange(u[0], u[1] + .01, .25), np.arange(aa[0], aa[1] + .01, .5); z = l.at(highest(l.z, 1), un, an) * .5 + l.at(l.z, un, an) * .5 + .025
        o = sheets(f, [(un, an, z, (0, 0, w, y1 - y0))], w, y1 - y0, mat); v[y0:y1] = bake(o, tex, w, y1 - y0); T.remove(o)
    return v[None]


if __name__ == "__main__":
    o = T.options(); spp, fine, tag, want = int(o.get("spp", 16)), int(o.get("ground", 256)), o.get("tag", "final"), o.get("part", "volume,ground,wide").split(","); T.build(world=False); g = T.Ground(); line = np.stack([R.X, R.Y], 1)
    for sun in SUNS:
        if o.get("sun", "both") not in ("both", sun["name"]): continue
        f = Frame(sun); lamp(f)
        def save(part, v, box, n, z=None): p = f"{OUT}/{tag}_{sun['name']}_{part}"; np.savez_compressed(p + ".tmp.npz", v=np.round(np.clip(v, 0, 1) * 65535).astype(np.uint16), box=np.array(box, float), n=n, z=np.zeros(1) if z is None else z.astype(np.float32)); os.replace(p + ".tmp.npz", p + ".npz"); log("saved", part, v.shape, "mean", [round(float(x), 3) for x in v.reshape(len(v), -1).mean(1)], "max", float(v.max()))
        if "ground" in want: save("ground", ground(f, g, sun["u"], sun["a"], fine), (sun["u"], sun["a"]), fine)
        if "volume" in want: v, z = volume(f, g, sun["u"], sun["a"], FINE, 4, (.5, 2.0), .25, 1.0, spp); save("volume", v, (sun["u"], sun["a"]), spp * 4 * len(SUB), z)
        if "wide" in want: u, a = f.wide(line); v, z = volume(f, g, u, a, WIDE, 2, (4.0, 8.0), 2.0, 4.0, spp * 2); save("wide", v, (u, a), spp * 2 * 2 * len(SUB), z)
