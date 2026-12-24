"""Runs in Blender. First half of props.pack (the second is make_props.py):

    blender -b --python pipeline/stage/props_bake.py

* lets props.build of the film place its things along the whole stage and writes down where every one of them stands and what it is made of -> build/stage/props_things.json
* bakes the film's materials (colour, roughness, metal, normals with all bumps and bevels, ambient occlusion) from the film's meshes onto the light shapes of props_shapes.py -> build/stage/props_bake.npz"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from film import BUILD, R
import bpy, numpy as np
import rk, env_scene as E, props, side_plan as PL, props_shapes as S

SS = 3; only = [x for x in sys.argv[sys.argv.index("--") + 1:]] if "--" in sys.argv else []; CPU = "cpu" in only; only = [x for x in only if x != "cpu"]
rk.reset(); scene = bpy.context.scene; col = rk.collection("PROPS"); lab = bpy.data.collections.new("PROTO"); scene.collection.children.link(lab); T0 = time.time(); info, joined = {}, {}

# ================================================================ record what the film builds
widths = {s: props.rng(7, s).uniform(1.35, 1.6) for s, _ in PL.CULVERTS}; CULVERT = min(widths, key=lambda s: abs(widths[s] - 1.475)); FENCE = f"fence_{PL.FENCES[0][0]}"; WOOD = (3, 17, 30, 45)
PROTO = {"post_1", "arrow_158", "arrow_404", "sign_moose_262", "sign_pass_508", "sign_bend_1010", f"culvert_{CULVERT}"}


def spy(name, f):
    def g(*a, **k): o = f(*a, **k); info[o.name] = dict(call=name, a=a, k=k); return o
    return g


def keep(o, name, i): me = o.data.copy(); me.transform(o.matrix_world); q = bpy.data.objects.new(f"{name}|{i}|{o.name.split('.')[0]}", me); lab.objects.link(q); return q


def join(parts, name, real=props.join):
    bpy.context.view_layer.update(); rec = [(o.name.split(".")[0], np.array(o.matrix_world), info.get(o.name)) for o in parts]
    if (name in PROTO or name.startswith("pole_")) and name not in joined: [keep(o, name, i) for i, o in enumerate(parts)]
    if name == FENCE: [keep(parts[i], name, i) for i in WOOD]
    o = real(parts, name); info[o.name] = rec[0][2] if name == "log" else dict(call="join")
    if name != "log": joined[o.name] = rec                                                        # two posts of a pair have the same name, Blender adds a number to the second
    return o


for n in ("lathe", "sweep", "mesh"): setattr(rk, n, spy(n, getattr(rk, n)))
props.join = join; out = props.build(-10, R.L + 10, col); bpy.context.view_layer.update(); L = lambda a: np.round(np.asarray(a, float), 5).tolist(); things = {}; tris = 0
for o in out: o.data.calc_loop_triangles(); tris += len(o.data.loop_triangles)
for o in out:
    n = o.name; kind = n.split("_")[0]; M = L(o.matrix_world); rec = joined[n]
    if kind in ("post", "arrow", "sign"): things[n] = dict(kind=kind, M=M)
    elif kind == "culvert": things[n] = dict(kind=kind, M=M, w=float(widths[int(n.split("_")[1].split(".")[0])]))
    elif kind == "fence": things[n] = dict(kind=kind, posts=[dict(M=L(m), h=float(i["a"][1][3][1])) for _, m, i in rec])
    elif kind == "wires": things[n] = dict(kind=kind, lines=[L(i["a"][1]) for _, _, i in rec])
    elif kind == "stakes": things[n] = dict(kind=kind, posts=[dict(M=L(m)) for _, m, i in rec])
    elif kind == "tape": things[n] = dict(kind=kind, spans=[dict(V=L(i["a"][1]), along=L(i["k"]["uv"][::2, 1])) for _, _, i in rec])
    elif kind == "pole": things[n] = dict(kind=kind, M=M, rods=[dict(path=L(i["a"][1]), r=i["k"]["r"]) for _, _, i in rec])
    elif kind == "timber": things[n] = dict(kind=kind, M=M, logs=[dict(M=L(m), V=L(np.asarray(i["a"][1]).reshape(9, 26, 3))) for q, m, i in rec if q == "log"], bearers=[L(m) for q, m, i in rec if q == "bearer"])
print(len(out), "things of the film with", tris, "triangles", {k: sum(t["kind"] == k for t in things.values()) for k in {t["kind"] for t in things.values()}}, f"{time.time() - T0:.0f} s")

# concrete heads of the culverts: thinned out version of the film's mesh, without what the cap hides
hd = [o for o in lab.objects if o.name.startswith(f"culvert_{CULVERT}|")]; con = [o for o in hd if o.name.split("|")[2] in ("head", "cap")]


def arrays(o): me = o.data; me.calc_loop_triangles(); V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get("co", V); F = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get("vertices", F); return V.reshape(-1, 3), F.reshape(-1, 3)


VF = [arrays(o) for o in con]; h = VF[[o.name.split("|")[2] for o in con].index("head")]; c = VF[[o.name.split("|")[2] for o in con].index("cap")]; mid = h[0][h[1]].mean(1); F0 = h[1][mid[:, 2] < .0]; V = np.concatenate([h[0], c[0]]); F = np.concatenate([F0, c[1] + len(h[0])])
for lod, n in ((0, 900), (1, 150)):
    o = rk.mesh("thin", V, F, None, smooth=None, col=lab); m = o.modifiers.new("d", "DECIMATE"); m.ratio = n / len(F); m.use_collapse_triangulate = True; rk.apply(o); a, b = arrays(o); u, i = np.unique(b, return_inverse=True); things[f"head_{lod}"] = dict(kind="head", w=float(widths[CULVERT]), V=L(a[u]), F=i.reshape(-1, 3).tolist()); bpy.data.objects.remove(o); print("culvert head, lod", lod, len(b), "triangles")
json.dump(things, open(os.path.join(BUILD, "props_things.json"), "w"), separators=(",", ":"))

# ================================================================ bake
None if CPU else rk.gpu(scene); scene.world = bpy.data.worlds.new("W"); scene.world.light_settings.distance = .5; scene.render.engine = "CYCLES"; b = scene.render.bake; b.margin = 0; b.use_clear = True; b.normal_space = "TANGENT"; b.normal_r, b.normal_g, b.normal_b = "POS_X", "POS_Y", "POS_Z"; scene.cycles.use_denoising = False
for o in col.objects: o.hide_render = True
nodes = {}
for m in bpy.data.materials:
    if not m.use_nodes: continue
    nt = m.node_tree; P = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None); O = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None)
    if P is None or O is None: continue
    def src(name, node, sock):
        i = P.inputs[name]
        if i.links: nt.links.new(i.links[0].from_socket, node.inputs[sock])
        else: node.inputs[sock].default_value = i.default_value
    e = nt.nodes.new("ShaderNodeEmission"); src("Base Color", e, 0); c = nt.nodes.new("ShaderNodeCombineXYZ"); src("Roughness", c, 1); src("Metallic", c, 2); q = nt.nodes.new("ShaderNodeEmission"); nt.links.new(c.outputs[0], q.inputs[0]); nodes[m.name] = (nt, O, dict(base=e.outputs[0], orm=q.outputs[0], real=P.outputs[0]))


def show(mode): [nt.links.new(o[mode], O.inputs["Surface"]) for nt, O, o in nodes.values()]


target = bpy.data.materials.new("TARGET"); target.use_nodes = True; tn = target.node_tree.nodes.new("ShaderNodeTexImage"); target.node_tree.nodes.active = tn; tn.select = True
res = dict(np.load(os.path.join(BUILD, "props_bake.npz"))) if only else {}                              # some islands only: the others stay as they are


def low_mesh(p):
    V = p.surface(); o = rk.mesh("low", V, p.F.astype(np.int32), target, uv=p.U, smooth=None, col=lab); o.data.polygons.foreach_set("use_smooth", np.ones(len(p.F), bool)); o.data.normals_split_custom_set_from_vertices(p.N.tolist()); return o


def bake(island, low, high=None, around=(), ext=.004, dist=.03):
    """high: meshes that the rays look for; around: what else throws shadows. The ground is not part of it: the soft light of the forest in the game contains it already."""
    if only and not any(island.startswith(x) for x in only): bpy.data.objects.remove(low); return
    w, h = S.pixels(island); im = bpy.data.images.new("bake", w * SS, h * SS, alpha=True, float_buffer=True); im.colorspace_settings.name = "Non-Color"; tn.image = im; seen = set(high or ()) | set(around)
    for o in lab.objects: o.hide_render = o not in seen and o is not low; o.hide_set(False); o.select_set(False)
    b.use_selected_to_active = high is not None; b.cage_extrusion = ext; b.max_ray_distance = dist; [o.select_set(True) for o in (high or ())]; low.select_set(True); bpy.context.view_layer.objects.active = low
    for mode, kind, name, spp in (("base", "EMIT", "base", 4), ("orm", "EMIT", "orm", 4), ("real", "NORMAL", "nrm", 4), ("real", "AO", "ao", 64)):
        show(mode); scene.cycles.samples = spp; bpy.ops.object.bake(type=kind); a = np.empty(w * h * SS * SS * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h, SS, w, SS, 4)[::-1, ::-1]
        if name == "base": hit = a[..., :3].max(-1, keepdims=True) > 1e-5                  # rays that found nothing leave black; no material of the film is that dark
        k = hit.sum((1, 3)); v = (a[..., :3] * hit).sum((1, 3)) / np.maximum(k, 1); res[f"{island}|{name}"] = v.astype(np.float16)
    res[island + "|cover"] = (k[..., 0] / SS ** 2).astype(np.float16); bpy.data.objects.remove(low); bpy.data.images.remove(im); print(f"{island:16s}{w:5d} x{h:4d}  filled {res[island + '|cover'].mean():.2f}  colour {np.round(res[island + '|base'].astype(float)[res[island + '|cover'] > .5].mean(0), 3)}  ao {res[island + '|ao'].astype(float)[res[island + '|cover'] > .5].mean():.2f}  {time.time() - T0:.0f} s")


def proto(name, *kinds): q = [o for o in lab.objects if o.name.startswith(name + "|")]; return [o for o in q if not kinds or o.name.split("|")[2].split("_")[0] in kinds]
def part(parts, island): return next(p for p in parts if p.island == island)


p = S.post(); q = proto("post_1")
for i in ("post_front", "post_back", "post_side", "post_top"): bake(i, low_mesh(part(p, i)), q)
for name, kind in (("arrow_158", 1), ("arrow_404", -1)): i = "board_right" if kind > 0 else "board_left"; bake(i, low_mesh(part(S.board(kind), i)), proto(name, "bd", "ar", "txt"), proto(name), ext=.003)
p = S.board(1); q = proto("arrow_158"); bake("board_back", low_mesh(p[1]), proto("arrow_158", "bd"), q, ext=.001, dist=.01); lg = [x for x in p if x.island == "board_leg"][:4]; n = np.cumsum([0] + [len(x.V) for x in lg]); one = S.Part("board_leg", np.concatenate([x.V for x in lg]), np.concatenate([x.N for x in lg]), np.concatenate([x.U for x in lg]), np.concatenate([x.F + a for x, a in zip(lg, n)])); bake("board_leg", low_mesh(one), proto("arrow_158", "lg")[:1], q, ext=.0015, dist=.01)
for name, kind in (("sign_moose_262", "moose"), ("sign_pass_508", "pass"), ("sign_bend_1010", "bend")):
    p = S.sign(kind); q = proto(name); bake("sign_" + kind, low_mesh(part(p, "sign_" + kind)), proto(name, "rim", "in", "moose", "txt", "chev"), q, ext=.003)
    if kind != "bend": i = "sign_moose_back" if kind == "moose" else "sign_back"; bake(i, low_mesh(part(p, i)), proto(name, "back"), q, ext=.001, dist=.01)
q = proto("sign_pass_508"); bake("sign_tube", low_mesh(S.rod("sign_tube", [(0, .036, -.15), (0, .036, 2.17)], .030, (1 - 2.32 / 2.49, 1), 40)), proto("sign_pass_508", "post"), q)      # measured from its upper end: there the plate of every sign shades it in the same way
# snow pole: the ones with the longest cane and the longest top
P = {n: t for n, t in things.items() if t["kind"] == "pole"}; span = lambda n, i: P[n]["rods"][i]["path"][-1][2] - P[n]["rods"][i]["path"][0][2]
for i, (island, z0, size, r) in enumerate((("pole_cane", -.05, S.CANE, .0125), ("pole_red", None, S.RED, .0135), ("pole_band", None, .10, .0146))):
    n = max(P, key=lambda n: span(n, min(i, 1))); q = proto(n); rods = P[n]["rods"]; print(island, "from", n, "length", round(span(n, i), 3)); A = np.array(rods[i]["path"]); z0 = A[0, 2] if z0 is None else z0; z = np.linspace(max(z0, A[0, 2]), A[-1, 2], 7); path = np.stack([np.interp(z, A[:, 2], A[:, k]) for k in range(3)], 1); bake(island, low_mesh(S.rod(island, path, r, (z - z0) / size, 40)), [q[i]], q[:i + 1], ext=.003, dist=.01)      # without the band: it sits at another height on every pole
for j, i in enumerate(WOOD):
    t = things[FENCE]["posts"][i]; M = np.array(t["M"]); q = [o for o in lab.objects if o.name.startswith(f"{FENCE}|{i}|")]; bake(f"wood_{j}", low_mesh(S.fence_post(t["h"], f"wood_{j}", 40).moved(M)), q, ext=.008, dist=.04)
q = proto(f"culvert_{CULVERT}")
for p in S.head(things["head_0"]["V"], things["head_0"]["F"]): bake(p.island, low_mesh(p), [o for o in q if o.name.split("|")[2] in ("head", "cap")], q, ext=.03, dist=.08)


def flat(island, material, V, uv, nrm):
    """A plane that wears the material itself: first UV layer for the pattern, second one for the picture."""
    o = rk.mesh("low", V, np.array([[0, 1, 2, 3]]), bpy.data.materials[material], uv=uv, smooth=None, col=lab); u = o.data.uv_layers.new(name="bake"); u.data.foreach_set("uv", np.array([0, 0, 1, 0, 1, 1, 0, 1], np.float32)); o.data.uv_layers["UVMap"].active_render = True; o.data.uv_layers.active = u
    nt = bpy.data.materials[material].node_tree; t = nt.nodes.new("ShaderNodeTexImage"); global tn; old = tn; tn = t; nt.nodes.active = t; t.select = True; bake(island, o); tn = old


w, h = S.BARK; flat("bark", "PR_bark", [(0, 0, 0), (w, 0, 0), (w, h, 0), (0, h, 0)], np.array([(0, -h / 2), (w, -h / 2), (w, h / 2), (0, h / 2)]), None)
for i, (x, z) in enumerate(((-1.5, .20), (-.4, .55), (.7, .30), (1.6, .75))): r = .138; flat(f"end_{i}", "PR_logend", [(x - r, -1.8, z - r), (x + r, -1.8, z - r), (x + r, -1.8, z + r), (x - r, -1.8, z + r)], np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)]) * .125, None)
np.savez_compressed(os.path.join(BUILD, "props_bake.npz"), **res); print("done", f"{time.time() - T0:.0f} s")
