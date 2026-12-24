"""How much light the sheen of the film's cloth throws back, by the angle of view: a plane under an even white sky, only the sheen of the Principled shader. Prints a table for in_tex.py (SHEEN).
Usage: blender -b --python in_sheen.py [-- roughness=.5]"""
import bpy, sys, math, numpy as np
a = dict(x.split("=", 1) for x in sys.argv[sys.argv.index("--") + 1:] if "=" in x) if "--" in sys.argv else {}
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 256; sc.cycles.use_denoising = False; sc.render.resolution_x = sc.render.resolution_y = 16; sc.view_settings.view_transform = "Raw"
w = bpy.data.worlds.new("w"); w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1); sc.world = w
bpy.ops.mesh.primitive_plane_add(size=50); o = bpy.context.object; m = bpy.data.materials.new("m"); m.use_nodes = True; o.data.materials.append(m); p = m.node_tree.nodes["Principled BSDF"].inputs
p["Base Color"].default_value = (0, 0, 0, 1); p["Specular IOR Level"].default_value = 0; p["Sheen Weight"].default_value = 1; p["Sheen Roughness"].default_value = float(a.get("roughness", .5)); p["Sheen Tint"].default_value = (1, 1, 1, 1)
c = bpy.data.cameras.new("c"); c.type = "ORTHO"; c.ortho_scale = .1; k = bpy.data.objects.new("c", c); sc.collection.objects.link(k); sc.camera = k; sc.render.image_settings.file_format = "OPEN_EXR"; out = []
for cs in (1, .9, .8, .7, .6, .5, .4, .3, .2, .1, .05):
    t = math.acos(cs); k.location = (10 * math.sin(t), 0, 10 * math.cos(t)); k.rotation_euler = (0, t, 0); sc.render.filepath = bpy.app.tempdir + "s.exr"; bpy.ops.render.render(write_still=True); im = bpy.data.images.load(sc.render.filepath); q = np.empty(16 * 16 * 4, "f4"); im.pixels.foreach_get(q); bpy.data.images.remove(im); out.append((cs, round(float(q.reshape(-1, 4)[:, 0].mean()), 4)))
print("SHEEN", out)
