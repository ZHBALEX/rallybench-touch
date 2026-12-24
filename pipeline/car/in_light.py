"""Light transport of the inside of the car, baked into the atlases with the whole car closed around it: how much light every texel gets from each of the 24 directions of the sky (see docs/ASSETS.md).
First hit = white, without the bump of the material; all later hits = the baked colours turned to grey, so that one bake holds three directions in R, G, B. The windscreen is open.
Side and rear panes: the film renders without caustics, so light that a rough surface finds by chance behind a pane is lost there and only a part of the light sampled on purpose arrives. in_film.py measured it (frame 150): about a fifth.
So the panes let through FILM_SHARE of the lobes; for the four lamps the rule of the film itself is used (shadow rays pass, others do not); `ind`, which serves for the sun (a lamp, always sampled on purpose), has clear panes.
what: prt (8 pictures) · ind (the same, bounced light only) · fill (the four soft lamps that the film hangs outside the windows, real colours) · white (uniform sky, to check the sum and as a clean guide for the filter in in_tex.py)
Writes BUILD_DIR/car_in/lt_<set>_<what><k>.npy f2 [H,W,3], top row first, NaN where no surface is.
Usage: blender -b --python in_light.py -- [sets=..] [what=prt,ind,fill,white] [spp=256] [size=4096] [k=0,1,..] [drop=SEAT_L tag=bare: without these objects, files lt_<set>.bare_*; for the helmet, which moves against the seat] [only=head: bakes the parts of this node only] [panes=clear tag=clear: side and rear panes let everything through, as the film does for reflections: for bare metal]"""
import json, os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import in_joined as J, in_mats as X
from in_scene import *

SIZE = dict(cabin=2048, driver=2048, wheel=1024); IND = 512; PANE = .885; FILM_SHARE = .20             # PANE: grey value of (.84,.90,.87), the film's shadow colour of one glass surface; a pane has two
FILL = (("FILL_L", (-1.30, .05, 1.42), (.0, .35, .80), .9, .55, 5.5, (.90, .96, 1)), ("FILL_R", (1.30, -.05, 1.42), (-.1, .3, .80), .9, .55, 6.5, (.90, .96, 1)), ("FILL_B", (.10, -1.50, 1.36), (-.05, .5, .80), 1.0, .45, 5.0, (.95, .97, 1)), ("FILL_W", (0, 1.05, 1.72), (0, .20, .80), 1.3, .5, 4.5, (.92, .97, 1)))
ELEV = np.radians((-25.0, 8.0, 45.0))


def lobes(d):
    """Weights of the 24 lobes for directions d [...,3] in car space -> [...,24]"""
    az = np.arctan2(d[..., 0], d[..., 1]); el = np.arcsin(np.clip(d[..., 2], -1, 1)); out = np.empty(d.shape[:-1] + (24,), "f4")
    A = [np.cos(np.pi / 2 * np.minimum(np.abs((az - np.radians(45 * j) + np.pi) % (2 * np.pi) - np.pi) / np.radians(45), 1)) ** 2 for j in range(8)]
    t = np.clip((el - ELEV[0]) / (ELEV[1] - ELEV[0]), 0, 1); u = np.clip((el - ELEV[1]) / (ELEV[2] - ELEV[1]), 0, 1); B = [np.cos(np.pi / 2 * t) ** 2, np.where(el < ELEV[1], np.sin(np.pi / 2 * t) ** 2, np.cos(np.pi / 2 * u) ** 2), np.sin(np.pi / 2 * u) ** 2]
    for b in range(3):
        for j in range(8): out[..., j + 8 * b] = A[j] * B[b]
    return out


def sky(k, W=1024):
    """World whose radiance is lobe 3k, 3k+1, 3k+2 in R, G, B (k < 0: white, None: black)."""
    w = bpy.data.worlds.new("IN_sky"); w.use_nodes = True; nt = w.node_tree; bg = next(n for n in nt.nodes if n.type == "BACKGROUND")
    if k is None or k < 0: v = 1e-6 if k is None else 1.0; bg.inputs["Color"].default_value = (v, v, v, 1); return w
    H = W // 2; v, u = np.meshgrid((np.arange(H) + .5) / H, (np.arange(W) + .5) / W, indexing="ij"); ph = (.5 - u) * 2 * np.pi; th = (v - .5) * np.pi; d = np.stack([np.cos(th) * np.cos(ph), np.cos(th) * np.sin(ph), np.sin(th)], -1); L = lobes(d)[..., 3 * k:3 * k + 3]
    im = bpy.data.images.new("IN_sky", W, H, float_buffer=True, is_data=True); im.pixels.foreach_set(np.concatenate([L, np.ones((H, W, 1), "f4")], -1).astype("f4").ravel()); im.update(); im.pack(); e = nt.nodes.new("ShaderNodeTexEnvironment"); e.image = im; nt.links.new(e.outputs[0], bg.inputs["Color"]); w.cycles.sampling_method = "MANUAL"; w.cycles.sample_map_resolution = 1024; return w


def grey(mat, sock):
    n = mat.node_tree.nodes.new("ShaderNodeRGBToBW"); mat.node_tree.links.new(sock, n.inputs[0]); return n.outputs[0]


def body_materials(obs):
    """Car body: real materials in grey, lamps off, panes = plain transparent grey."""
    done = set(); CLEAR.clear()
    for o in obs:
        for sl in o.material_slots:
            m = sl.material
            if not m or m.name in done: continue
            done.add(m.name); nt = m.node_tree
            if m.name.startswith("CAR_GLASS"):
                out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL"); t = nt.nodes.new("ShaderNodeBsdfTransparent"); lp = nt.nodes.new("ShaderNodeLightPath"); mx = nt.nodes.new("ShaderNodeMixShader"); bl = nt.nodes.new("ShaderNodeBsdfDiffuse"); bl.inputs["Color"].default_value = (0, 0, 0, 1); ch = nt.nodes.new("ShaderNodeMath"); ch.operation = "MAXIMUM"; nt.links.new(lp.outputs["Is Shadow Ray"], ch.inputs[0]); nt.links.new(ch.outputs[0], mx.inputs[0]); nt.links.new(bl.outputs[0], mx.inputs[1]); nt.links.new(t.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], out.inputs["Surface"]); CLEAR.append((t, ch)); continue
            for n in list(nt.nodes):
                if n.type == "EMISSION": [nt.links.remove(l) for l in list(n.inputs["Strength"].links)]; n.inputs["Strength"].default_value = 0
                if n.type == "BSDF_PRINCIPLED":
                    [nt.links.remove(l) for l in list(n.inputs["Emission Strength"].links)]; n.inputs["Emission Strength"].default_value = 0; i = n.inputs["Base Color"]
                    if i.is_linked: nt.links.new(grey(m, i.links[0].from_socket), i)
                    else: c = i.default_value; g = .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; i.default_value = (g, g, g, 1)


CLEAR = []
def panes(kind):
    """film: fifth of the light, all rays · lamps: rule of the film (only shadow rays pass, real tint) · clear: tinted hole"""
    v = PANE * (FILM_SHARE ** .5 if kind == "film" else 1); c = (.84, .90, .87, 1) if kind == "lamps" else (v, v, v, 1)
    for t, ch in CLEAR: t.inputs[0].default_value = c; ch.inputs[1].default_value = 0.0 if kind == "lamps" else 1.0


def baked_material(s, o, sw):
    """One material for a joined set: baked pictures in grey (triangles that are never seen: mean colour of their material), white for the first hit."""
    n0 = np.load(f"{OUT}/bk_{s}_base.npy", mmap_mode="r").shape[0]; me = o.data; F = len(me.polygons); mi = np.empty(F, "i4"); me.polygons.foreach_get("material_index", mi); uv = np.empty(F * 6, "f4"); me.uv_layers["atlas"].uv.foreach_get("vector", uv); uv = uv.reshape(-1, 3, 2); seen = uv[:, 0, 0] > -1
    b = np.load(f"{OUT}/bk_{s}_base.npy"); r = np.load(f"{OUT}/bk_{s}_orm.npy"); c = uv.mean(1); x = np.clip((c[:, 0] * n0).astype(int), 0, n0 - 1); y = np.clip(((1 - c[:, 1]) * n0).astype(int), 0, n0 - 1); lin = lambda v: np.where(v < .04045, v / 12.92, ((v + .055) / 1.055) ** 2.4); fb = lin(b[y, x] / 255.0) @ np.array(X.LUM); fr = r[y, x] / 255.0; k = int(mi.max()) + 1; w = np.bincount(mi[seen], minlength=k); avg = np.zeros((k, 3), "f4")
    for j, v in enumerate((fb, fr[:, 1], fr[:, 2])): avg[:, j] = np.bincount(mi[seen], v[seen], k) / np.maximum(w, 1)
    avg[w == 0] = (.05, .6, 0); J.put(me, "avg", "FLOAT_VECTOR", "FACE", avg[mi]); J.put(me, "seen", "FLOAT", "FACE", seen.astype("f4")); full = np.dstack([lin(b / 255.0) @ np.array(X.LUM), r[..., 1] / 255.0, r[..., 2] / 255.0, np.ones((n0, n0))]).astype("f4")[::-1]
    im = bpy.data.images.new("IN_mat_" + s, n0, n0, float_buffer=True, is_data=True); im.pixels.foreach_set(np.ascontiguousarray(full).ravel()); im.update(); im.pack()
    m = bpy.data.materials.new("IN_light_" + s); m.use_nodes = True; nt = m.node_tree; N, K = nt.nodes, nt.links; p = next(n for n in N if n.type == "BSDF_PRINCIPLED"); out = next(n for n in N if n.type == "OUTPUT_MATERIAL"); t = N.new("ShaderNodeTexImage"); t.image = im; u = N.new("ShaderNodeUVMap"); u.uv_map = "atlas"; K.new(u.outputs[0], t.inputs["Vector"]); a = N.new("ShaderNodeAttribute"); a.attribute_name = "avg"; v = N.new("ShaderNodeAttribute"); v.attribute_name = "seen"
    mx = N.new("ShaderNodeMix"); mx.data_type = "RGBA"; K.new(v.outputs["Fac"], mx.inputs["Factor"]); K.new(a.outputs["Color"], mx.inputs["A"] if "A" in mx.inputs else mx.inputs[6]); K.new(t.outputs["Color"], mx.inputs["B"] if "B" in mx.inputs else mx.inputs[7]); sp = N.new("ShaderNodeSeparateColor"); K.new(next(q for q in mx.outputs if q.type == "RGBA"), sp.inputs[0]); K.new(sp.outputs[0], p.inputs["Base Color"]); K.new(sp.outputs[1], p.inputs["Roughness"]); K.new(sp.outputs[2], p.inputs["Metallic"])
    lp = N.new("ShaderNodeLightPath"); d = N.new("ShaderNodeBsdfDiffuse"); d.inputs["Color"].default_value = (1, 1, 1, 1); d.inputs["Roughness"].default_value = 0; q = N.new("ShaderNodeMixShader"); K.new(lp.outputs["Is Camera Ray"], q.inputs[0]); K.new(p.outputs[0], q.inputs[1]); K.new(d.outputs[0], q.inputs[2]); K.new(q.outputs[0], out.inputs["Surface"])
    clear = {i for i, x in enumerate(sw) if x["name"] in ("CAB_Water", "CAB_InstrumentGlass")}; g = bpy.data.materials.new("IN_clear_" + s); g.use_nodes = True; gt = g.node_tree; lp2 = gt.nodes.new("ShaderNodeLightPath"); tr = gt.nodes.new("ShaderNodeBsdfTransparent"); df = gt.nodes.new("ShaderNodeBsdfDiffuse"); df.inputs["Color"].default_value = (1, 1, 1, 1); q2 = gt.nodes.new("ShaderNodeMixShader"); gt.links.new(lp2.outputs["Is Camera Ray"], q2.inputs[0]); gt.links.new(tr.outputs[0], q2.inputs[1]); gt.links.new(df.outputs[0], q2.inputs[2]); gt.links.new(q2.outputs[0], next(n for n in gt.nodes if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
    me.materials.clear(); me.materials.append(m); me.materials.append(g); me.polygons.foreach_set("material_index", np.isin(mi, list(clear)).astype("i4")); me.update(); return [m, g]


def lamps():
    out = []
    for nm, loc, tgt, sx, sy, pw, c in FILL: l = bpy.data.lights.new(nm, "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = sx, sy; l.color = c; l.energy = pw; o = bpy.data.objects.new(nm, l); bpy.context.scene.collection.objects.link(o); o.location = loc; o.rotation_euler = rk.look_at(Vector(loc), Vector(tgt)); o.visible_camera = o.visible_glossy = o.visible_transmission = False; o.hide_render = True; out.append(o)
    return out


def shrink(px, mask, n):
    """Mean over the covered texels only: a small chart keeps its own light in the smaller picture."""
    f = px.shape[0] // n; w = mask.astype("f4"); a = np.zeros((n, n, 3), "f4"); b = np.zeros((n, n), "f4")
    for j in range(f):
        for i in range(f): a += px[j::f, i::f] * w[j::f, i::f, None]; b += w[j::f, i::f]
    a[b > 0] /= b[b > 0][:, None]; a[b == 0] = np.nan; return a


def ready():
    """Waits until in_bake.py has written the pictures of all three sets for the present atlas."""
    new = lambda s, w: os.path.exists(f"{OUT}/bk_{s}_{w}.npy") and os.path.getmtime(f"{OUT}/bk_{s}_{w}.npy") > os.path.getmtime(f"{OUT}/atlas_{s}.npz")
    while not all(new(s, w) for s in SETS_ALL for w in ("base", "orm", "mask")): time.sleep(2)
    time.sleep(3)


def setup(sets, drop=()):
    """Scene with the three joined sets in light materials, the car around them, render settings of the film."""
    S = load(); sc = J.gpu(); R = J.replace(S, SETS_ALL, drop=drop); body_materials(S["car"]); ready(); M = {s: baked_material(s, *R[s]) for s in SETS_ALL}; c = sc.cycles; c.max_bounces = 9; c.diffuse_bounces = 6; c.glossy_bounces = 4; c.transparent_max_bounces = 24; c.caustics_reflective = c.caustics_refractive = False; c.blur_glossy = .6; c.sample_clamp_indirect = 0; return S, R, M, sc


SETS_ALL = ("cabin", "driver", "wheel")


def main():
    a = args(); sets = a.get("sets", "cabin,driver,wheel").split(","); what = a.get("what", "prt,ind,fill,white").split(","); S, R, M, sc = setup(sets, tuple(x for x in a.get("drop", "").split(",") if x)); tag = "." + a["tag"] if "tag" in a else ""; c = sc.cycles; L = lamps(); bk = sc.render.bake; bk.margin = 0; bk.use_clear = True; bk.target = "IMAGE_TEXTURES"; bk.use_pass_color = False; spp = int(a.get("spp", 256)); log("scene ready")
    skies = {}; uvl = "atlas"
    if "only" in a:                                          # bakes the parts of one node only; all others stay in the scene
        uvl = "atlas_part"
        for s in sets: me = R[s][0].data; F = len(me.polygons); ob = np.empty(F, "f4"); me.attributes["obj"].data.foreach_get("value", ob); ob = ob.round().astype("i4"); k = np.array([x["node"] == a["only"] for x in json.load(open(f"{OUT}/src_{s}.json"))["objects"]])[ob]; uv = np.empty(F * 6, "f4"); me.uv_layers["atlas"].uv.foreach_get("vector", uv); uv = uv.reshape(-1, 6); uv[~k] = -9; me.uv_layers.new(name=uvl, do_init=False).uv.foreach_set("vector", uv.ravel()); log(s, "only", a["only"], int(k.sum()), "of", F, "triangles")
    for w in what:
        for k in ([int(x) for x in a["k"].split(",")] if "k" in a and w in ("prt", "ind") else range(8) if w in ("prt", "ind") else [0]):
            key = k if w in ("prt", "ind") else -1 if w.startswith("white") else None; skies[key] = skies.get(key) or sky(key); sc.world = skies[key]; panes("lamps" if w == "fill" else "clear" if w in ("ind", "whiteclear") else a.get("panes", "film")); [setattr(o, "hide_render", w != "fill") for o in L]
            for s in sets:
                o = R[s][0]; big = int(a.get("size", SIZE[s] * 2)); big = min(big, IND * 2) if w == "ind" else big; n = IND if w == "ind" else SIZE[s]; mask = np.load(f"{OUT}/bk_{s}_mask.npy"); f = mask.shape[0] // big; mk = mask if f == 1 else mask.reshape(big, f, big, f).any((1, 3))
                nm = f"IN_t{big}"; im = bpy.data.images.get(nm) or bpy.data.images.new(nm, big, big, alpha=True, float_buffer=True, is_data=True); bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o; o.data.uv_layers.active = o.data.uv_layers[uvl]
                for m in M[s]: t = m.node_tree.nodes.get("IN_target") or m.node_tree.nodes.new("ShaderNodeTexImage"); t.name = "IN_target"; t.image = im; m.node_tree.nodes.active = t
                c.samples = spp * (4 if s == "wheel" else 1) * (4 if w in ("white", "fill") else 1); t0 = time.time(); bpy.ops.object.bake(type="DIFFUSE", pass_filter={"INDIRECT"} if w == "ind" else {"DIRECT", "INDIRECT"}, uv_layer=uvl); t1 = time.time(); px = np.empty(big * big * 4, "f4"); im.pixels.foreach_get(px); px = px.reshape(big, big, 4)[::-1][..., :3]
                q = shrink(px, mk, n); np.save(f"{OUT}/lt_{s}{tag}_{w}{k}.npy", q.astype("f2")); log(s, w, k, "%.1f s" % (t1 - t0), "covered %.1f %%" % (100 * np.isfinite(q[..., 0]).mean()), "mean", np.nanmean(q, (0, 1)), "max", np.nanmax(q, (0, 1)))


if __name__ == "__main__": main()
