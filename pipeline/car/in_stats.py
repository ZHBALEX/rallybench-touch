"""Inventory of the inside of the car: objects, triangles, surface, materials, node types, uv layers, attributes. Prints a table and writes stats.json."""
import os, sys, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from in_scene import *
a = args(); C = load(a.get("parts", "cabin,driver,wheel").split(",")); dg = bpy.context.evaluated_depsgraph_get(); R = []; mats = {}
for part, c in C.items():
    for o in c:
        if o.type not in ("MESH", "CURVE", "FONT"): R.append(dict(part=part, name=o.name, type=o.type, parent=o.parent and o.parent.name)); continue
        me = evaluated(o, dg); me.calc_loop_triangles(); M = o.matrix_world; n = len(me.vertices); v = np.empty(n * 3, np.float32); me.vertices.foreach_get("co", v); v = v.reshape(-1, 3) @ np.array(M)[:3, :3].T + np.array(M)[:3, 3]
        t = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get("vertices", t); t = t.reshape(-1, 3); ar = float(np.linalg.norm(np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]), axis=1).sum() / 2) if len(t) else 0
        ms = [m.name if m else None for m in me.materials]; [mats.setdefault(m, []).append(o.name) for m in ms]
        R.append(dict(part=part, name=o.name, type=o.type, parent=o.parent and o.parent.name, hide=o.hide_render, tris=len(t), verts=n, area=ar, lo=v.min(0).round(4).tolist() if n else None, hi=v.max(0).round(4).tolist() if n else None, mats=ms, uv=[l.name for l in me.uv_layers], uvactive=me.uv_layers.active and me.uv_layers.active.name, uvrender=next((l.name for l in me.uv_layers if l.active_render), None),
                      attrs=[(x.name, x.data_type, x.domain) for x in me.attributes if x.name not in ("position", ".edge_verts", ".corner_vert", ".corner_edge", "sharp_face", "sharp_edge", "material_index", "UVMap", ".select_vert", ".select_edge", ".select_poly")], keys=len(o.data.shape_keys.key_blocks) if getattr(o.data, "shape_keys", None) else 0, det=M.determinant(), scale=[round(x, 5) for x in M.to_scale()], mods=[m.type for m in o.modifiers], shared=o.data.users)); bpy.data.meshes.remove(me)
MM = {}
for m in bpy.data.materials:
    if m.name not in mats or not m.node_tree: continue
    nt = m.node_tree; k = {}; coords = set(); images = set(); atts = set(); uvs = set()
    for n in nt.nodes:
        k[n.bl_idname.replace("ShaderNode", "")] = k.get(n.bl_idname.replace("ShaderNode", ""), 0) + 1
        if n.type == "TEX_COORD": coords |= {s.name for s in n.outputs if s.is_linked}
        if n.type == "NEW_GEOMETRY": coords |= {"geo." + s.name for s in n.outputs if s.is_linked}
        if n.type == "OBJECT_INFO": coords |= {"info." + s.name for s in n.outputs if s.is_linked}
        if n.type == "LIGHT_PATH": coords |= {"path." + s.name for s in n.outputs if s.is_linked}
        if n.type == "LAYER_WEIGHT": coords |= {"lw." + s.name for s in n.outputs if s.is_linked}
        if n.type == "TEX_IMAGE" and n.image: images.add(f"{n.image.name} {n.image.size[0]}x{n.image.size[1]} {n.image.colorspace_settings.name} {n.projection} {n.extension} {n.interpolation}")
        if n.type == "ATTRIBUTE": atts.add(f"{n.attribute_type}:{n.attribute_name}")
        if n.type == "UVMAP": uvs.add(n.uv_map)
        if n.type == "TEX_IMAGE" and not n.inputs[0].is_linked: coords.add("image without vector")
        if n.type.startswith("TEX_") and n.type not in ("TEX_IMAGE", "TEX_COORD") and not n.inputs["Vector"].is_linked: coords.add("texture without vector " + n.type)
    p = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None); pi = {}
    if p:
        for s in p.inputs:
            if s.is_linked: pi[s.name] = "LINK"
            elif s.type == "VALUE": pi[s.name] = round(s.default_value, 4)
            elif s.type == "RGBA": pi[s.name] = [round(x, 4) for x in s.default_value[:3]]
    out = next((n for n in nt.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None)
    MM[m.name] = dict(nodes=k, coords=sorted(coords), images=sorted(images), attrs=sorted(atts), uvs=sorted(uvs), principled=pi, surface=out.inputs["Surface"].links[0].from_node.type if out and out.inputs["Surface"].is_linked else None, disp=bool(out and out.inputs["Displacement"].is_linked), users=len(mats[m.name]))
json.dump(dict(objects=R, materials=MM), open(OUT + "/stats.json", "w")); print("objects", len(R), "tris", {p: sum(r.get("tris", 0) for r in R if r["part"] == p) for p in C})
