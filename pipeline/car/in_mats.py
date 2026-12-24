"""Materials of the film for one joined mesh per set: everything that depends on the single object (its own coordinates, its random number, box projection along its own axes) is read from
attributes of the joined mesh instead. Every material also gets an "output switch": show(mats, "base") makes all of them glow with their base colour, "nrm" with their normal and so on."""
import bpy

LUM = (0.2126, 0.7152, 0.0722)


def _box(blend):
    """Weights of the three sides of a box projection, computed like Cycles does it, but along the axes of the original object (attribute `on`)."""
    name = f"IN_BOX_{blend:.3f}"; g = bpy.data.node_groups.get(name)
    if g: return g
    g = bpy.data.node_groups.new(name, "ShaderNodeTree"); N, K = g.nodes, g.links; [g.interface.new_socket(s, in_out="OUTPUT", socket_type="NodeSocketFloat") for s in ("x", "y", "z", "sx", "sy", "sz")]; out = N.new("NodeGroupOutput")
    def m(op, a, b=None, c=None, clamp=False):
        n = N.new("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp
        for i, v in enumerate((a, b, c)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: K.new(v, n.inputs[i])
        return n.outputs[0]
    at = N.new("ShaderNodeAttribute"); at.attribute_name = "on"; s = N.new("ShaderNodeSeparateXYZ"); K.new(at.outputs["Vector"], s.inputs[0]); sx, sy, sz = s.outputs; ax, ay, az = m("ABSOLUTE", sx), m("ABSOLUTE", sy), m("ABSOLUTE", sz); su = m("MAXIMUM", m("ADD", m("ADD", ax, ay), az), 1e-8); x, y, z = (m("DIVIDE", q, su) for q in (ax, ay, az))
    li = .5 * (1 + blend); add = lambda a, b: m("ADD", a, b); mul = lambda a, b: m("MULTIPLY", a, b); gt = lambda a, b: m("GREATER_THAN", a, b); lt = lambda a, b: m("LESS_THAN", a, b)
    one = [mul(gt(x, mul(add(x, y), li)), gt(x, mul(add(x, z), li))), mul(gt(y, mul(add(x, y), li)), gt(y, mul(add(y, z), li))), mul(gt(z, mul(add(x, z), li)), gt(z, mul(add(y, z), li)))]
    pick = lambda c, a, b: add(mul(c, a), mul(m("SUBTRACT", 1.0, c), b))                       # c ? a : b
    if blend > 0:
        two = lambda a, b: m("DIVIDE", m("SUBTRACT", m("DIVIDE", a, m("MAXIMUM", add(a, b), 1e-8)), .5 * (1 - blend)), blend, clamp=True); inv = lambda a: m("SUBTRACT", 1.0, a); thr = lambda a: m("DIVIDE", m("MULTIPLY_ADD", a, 2 - li, li - 1), 2 * li - 1)
        W = [thr(x), thr(y), thr(z)]
        c = lt(y, mul(add(x, z), 1 - li)); a = two(x, z); W = [pick(c, a, W[0]), pick(c, 0.0, W[1]), pick(c, inv(a), W[2])]
        c = lt(x, mul(add(y, z), 1 - li)); a = two(y, z); W = [pick(c, 0.0, W[0]), pick(c, a, W[1]), pick(c, inv(a), W[2])]
        c = lt(z, mul(add(x, y), 1 - li)); a = two(x, y); W = [pick(c, a, W[0]), pick(c, inv(a), W[1]), pick(c, 0.0, W[2])]
    else: W = [1.0, 0.0, 0.0]
    for i in (2, 1, 0): W = [pick(one[i], 1.0 if j == i else 0.0, W[j]) for j in range(3)]
    for i, v in enumerate((*W, lt(sx, 0.0), gt(sy, 0.0), gt(sz, 0.0))): K.new(v, out.inputs[i])
    return g


def _unbox(nt, t):
    """One image with box projection -> three flat ones."""
    N, K = nt.nodes, nt.links; src = t.inputs["Vector"].links[0].from_socket if t.inputs["Vector"].is_linked else None
    if src is None: a = N.new("ShaderNodeAttribute"); a.attribute_name = "gen"; src = a.outputs["Vector"]
    b = N.new("ShaderNodeGroup"); b.node_tree = _box(t.projection_blend); s = N.new("ShaderNodeSeparateXYZ"); K.new(src, s.inputs[0]); X, Y, Z = s.outputs
    def m(op, a, c):
        n = N.new("ShaderNodeMath"); n.operation = op
        for i, v in enumerate((a, c)): (K.new(v, n.inputs[i]) if not isinstance(v, (int, float)) else setattr(n.inputs[i], "default_value", v))
        return n.outputs[0]
    turn = lambda f, u: m("ADD", m("MULTIPLY", f, m("SUBTRACT", 1.0, u)), m("MULTIPLY", m("SUBTRACT", 1.0, f), u)); col = alpha = None
    for i, (u, v) in enumerate(((turn(b.outputs["sx"], Y), Z), (turn(b.outputs["sy"], X), Z), (turn(b.outputs["sz"], Y), X))):
        q = N.new("ShaderNodeTexImage"); q.image = t.image; q.interpolation = t.interpolation; q.extension = t.extension; c = N.new("ShaderNodeCombineXYZ"); K.new(u, c.inputs[0]); K.new(v, c.inputs[1]); K.new(c.outputs[0], q.inputs["Vector"])
        w = N.new("ShaderNodeVectorMath"); w.operation = "SCALE"; K.new(q.outputs["Color"], w.inputs[0]); K.new(b.outputs[i], w.inputs["Scale"]); al = m("MULTIPLY", q.outputs["Alpha"], b.outputs[i])
        if col is None: col, alpha = w.outputs[0], al
        else: a = N.new("ShaderNodeVectorMath"); K.new(col, a.inputs[0]); K.new(w.outputs[0], a.inputs[1]); col = a.outputs[0]; alpha = m("ADD", alpha, al)
    for l in list(t.outputs["Color"].links): K.new(col, l.to_socket)
    for l in list(t.outputs["Alpha"].links): K.new(alpha, l.to_socket)
    N.remove(t)


def patch(mat, names):
    """Copy of a material that reads object coordinates (`oc`) and random numbers (`ornd`) from the joined mesh. names: {attribute of the object: attribute of the joined mesh}"""
    c = mat.copy(); c.name = "IN_" + mat.name; nt = c.node_tree
    def attr(name): a = nt.nodes.new("ShaderNodeAttribute"); a.attribute_name = name; return a
    for n in list(nt.nodes):
        if n.type == "TEX_COORD":
            assert not (n.object and n.outputs["Object"].is_linked), mat.name; assert not any(n.outputs[k].is_linked for k in ("Generated", "Normal")), mat.name
            if n.outputs["Object"].is_linked: a = attr("oc"); [nt.links.new(a.outputs["Vector"], l.to_socket) for l in list(n.outputs["Object"].links)]
        elif n.type == "OBJECT_INFO":
            assert not any(o.is_linked for o in n.outputs if o.name != "Random"), mat.name
            if n.outputs["Random"].is_linked: a = attr("ornd"); [nt.links.new(a.outputs["Fac"], l.to_socket) for l in list(n.outputs["Random"].links)]
        elif n.type == "ATTRIBUTE" and n.attribute_name in names: n.attribute_name = names[n.attribute_name]
        elif n.type == "NEW_GEOMETRY" and n.outputs["Pointiness"].is_linked:                  # where a surface is turned over its edges point the other way: p -> 1 - p, so that the wear stays where the film has it
            to = [l.to_socket for l in n.outputs["Pointiness"].links]; t = attr("turned"); a = nt.nodes.new("ShaderNodeMath"); a.operation = "MULTIPLY_ADD"; nt.links.new(t.outputs["Fac"], a.inputs[0]); a.inputs[1].default_value = -2; a.inputs[2].default_value = 1
            b = nt.nodes.new("ShaderNodeMath"); b.operation = "MULTIPLY_ADD"; nt.links.new(n.outputs["Pointiness"], b.inputs[0]); nt.links.new(a.outputs[0], b.inputs[1]); nt.links.new(t.outputs["Fac"], b.inputs[2]); [nt.links.new(b.outputs[0], x) for x in to]
    for n in list(nt.nodes):
        if n.type == "TEX_IMAGE" and n.projection == "BOX": _unbox(nt, n)
    return c


WHAT = ("base", "nrm", "orm", "emit", "ao", "extra", "smooth")


def prepare(mat, coat_normal=("DRV_helmet_paint",), ao_dist=.02):
    """Adds one glowing output per entry of WHAT. orm = coat, roughness, metal; extra = sheen, specular level, coat roughness; smooth = normal without bump."""
    nt = mat.node_tree; N, K = nt.nodes, nt.links; b = next((n for n in N if n.type == "BSDF_PRINCIPLED"), None); out = next(n for n in N if n.type == "OUTPUT_MATERIAL" and n.is_active_output); keep = out.inputs["Surface"].links[0].from_socket if out.inputs["Surface"].is_linked else None; E = {"film": keep}
    def src(k):
        i = b.inputs[k]
        if i.is_linked: return i.links[0].from_socket
        v = i.default_value; n = N.new("ShaderNodeCombineXYZ") if hasattr(v, "__len__") else N.new("ShaderNodeValue")
        if hasattr(v, "__len__"): [setattr(n.inputs[j], "default_value", v[j]) for j in range(3)]
        else: n.outputs[0].default_value = v
        return n.outputs[0]
    def vec(*s): n = N.new("ShaderNodeCombineXYZ"); [K.new(q, n.inputs[i]) for i, q in enumerate(s)]; return n.outputs[0]
    def half(s): n = N.new("ShaderNodeVectorMath"); n.operation = "MULTIPLY_ADD"; K.new(s, n.inputs[0]); n.inputs[1].default_value = (.5, .5, .5); n.inputs[2].default_value = (.5, .5, .5); return n.outputs[0]
    geo = N.new("ShaderNodeNewGeometry"); S = {}
    if b:
        S["base"] = src("Base Color"); nk = "Coat Normal" if mat.name.replace("IN_", "").split(".")[0] in coat_normal and b.inputs["Coat Normal"].is_linked else "Normal"
        n0 = b.inputs[nk].links[0].from_socket if b.inputs[nk].is_linked else geo.outputs["Normal"]; S["nrm"] = half(n0); S["orm"] = vec(src("Coat Weight"), src("Roughness"), src("Metallic")); S["extra"] = vec(src("Sheen Weight"), src("Specular IOR Level"), src("Coat Roughness"))
        e = N.new("ShaderNodeVectorMath"); e.operation = "SCALE"; K.new(src("Emission Color"), e.inputs[0]); K.new(src("Emission Strength"), e.inputs["Scale"]); S["emit"] = e.outputs[0]
        a = N.new("ShaderNodeAmbientOcclusion"); a.samples = 8; a.inputs["Distance"].default_value = ao_dist; S["ao"] = a.outputs["AO"]
        if b.inputs["Normal"].is_linked: K.new(b.inputs["Normal"].links[0].from_socket, a.inputs["Normal"])
    S["smooth"] = half(geo.outputs["Normal"])
    for k, s in S.items(): e = N.new("ShaderNodeEmission"); K.new(s, e.inputs["Color"]); e.inputs["Strength"].default_value = 1; E[k] = e.outputs[0]
    z = N.new("ShaderNodeEmission"); z.inputs["Color"].default_value = (0, 0, 0, 1); E["black"] = z.outputs[0]; return dict(mat=mat, out=out, E=E, bsdf=b)


def show(sw, what):
    for m in sw: m["mat"].node_tree.links.new(m["E"].get(what, m["E"]["black"]) or m["E"]["black"], m["out"].inputs["Surface"])
