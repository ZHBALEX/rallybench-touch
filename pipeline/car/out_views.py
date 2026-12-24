"""Step 1b: which triangles the cameras of the game really see, counted in pictures in which every triangle has its own colour.

Writes views.npz, for every triangle of source.npz: hero (pixels in the view from the driver's eyes, head turned by up to 40 degrees), front and back (pixels in 90 views around the car, seen from its front side / from behind; the cabin hides what it hides in the film).
    blender -b --python pipeline/car/out_views.py"""
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from out_lib import *
import bpy
from mathutils import Matrix, Vector

z = np.load(path("source.npz")); names = [str(n) for n in z["names"]]; obj, T, V = z["obj"], z["T"], z["V"]; M = len(T); s = open_car(); W = 4096
for o in list(bpy.data.objects):
    if o.type == "MESH": o.hide_render = True
clear = np.array([base_name(n).startswith(LAMP_INSIDE + GLASS + ("DECAL_", "HEAD_LENS", "AUX_LENS")) for n in names]); k = ~clear[obj]; ids = np.nonzero(k)[0]; uv = np.repeat(np.stack([((ids % W) + .5) / W, ((ids // W) + .5) / W], 1)[:, None], 3, 1)


def number(n, l):
    """Red, green = number of the triangle, blue = seen from behind."""
    u, g, c, q = n.new("ShaderNodeUVMap"), n.new("ShaderNodeNewGeometry"), n.new("ShaderNodeSeparateXYZ"), n.new("ShaderNodeCombineColor"); u.uv_map = "TRI"; l.new(u.outputs[0], c.inputs[0]); l.new(c.outputs[0], q.inputs[0]); l.new(c.outputs[1], q.inputs[1]); l.new(g.outputs["Backfacing"], q.inputs[2]); return q.outputs[0]


black = flat_material("BLACK"); next(n for n in black.node_tree.nodes if n.type == "EMISSION").inputs[0].default_value = (0, 0, 0, 1); inner = {True: interior(True)}
for o in inner[True]:
    if any(m and any(q in m.name.upper() for q in ("GLASS", "VISOR", "DROP", "WATER")) for m in o.data.materials): o.hide_render = True; continue
    o.data.materials.clear(); o.data.materials.append(black)
driver = [o for o in inner[True] if o.users_collection and any("DRIVER" in c.name.upper() for c in o.users_collection)]; log("driver objects", len(driver)); build("ID", V, T[k], None, {"TRI": uv}, [flat_material("ID", number)])
r = s.render; cycles(1, 0); r.use_persistent_data = True; s.cycles.pixel_filter_type = "BOX"; s.cycles.filter_width = .01; r.film_transparent = False; r.use_compositing = r.use_sequencer = False; r.image_settings.file_format = "OPEN_EXR"; r.image_settings.color_depth = "32"; r.resolution_percentage = 100; s.view_settings.view_transform = "Raw"; w = bpy.data.worlds.new("W"); s.world = w; w.use_nodes = True
for n in w.node_tree.nodes:
    if n.type == "BACKGROUND": n.inputs[1].default_value = 0
cam = bpy.data.cameras.new("P"); co = bpy.data.objects.new("P", cam); s.collection.objects.link(co); s.camera = co; cam.clip_start = .01


def shoot(mask=None):
    p = path("views_tmp.exr"); r.filepath = p; bpy.ops.render.render(write_still=True); a = load_img(p); t = np.round(a[..., 0] * W - .5).astype(int) + np.round(a[..., 1] * W - .5).astype(int) * W; ok = a[..., 0] > 0
    if mask is not None: ok &= mask
    b = a[..., 2] > .5; return np.bincount(t[ok & ~b], minlength=M)[:M], np.bincount(t[ok & b], minlength=M)[:M]


# ---- from outside
front, back = np.zeros(M, np.int64), np.zeros(M, np.int64); cam.type = "PERSP"; cam.sensor_fit = "HORIZONTAL"; r.resolution_x, r.resolution_y = 2560, 1440
views = [(math.radians(a + 7.5 * (i % 2)), h, 4.4, (0, 0, .62), 54) for i, h in enumerate((.30, .9, 1.7, 3.2)) for a in range(0, 360, 20)] + [(math.radians(a), h, 2.0, (x, y, .36), 40) for x in (-.78, .78) for y in (-1.23, 1.23) for a in ((60, 90, 120) if x > 0 else (240, 270, 300)) for h in (.45,)] + [(math.radians(a), .7, 2.2, (0, y, .6), 60) for y, a in ((1.9, 0), (1.9, 35), (1.9, -35), (-1.7, 180), (-1.7, 145), (-1.7, 215))]
for i, (a, h, d, at, fov) in enumerate(views):
    p = np.array([at[0] + d * math.sin(a), at[1] + d * math.cos(a), h]); co.matrix_world = Matrix.Translation(p) @ (Vector(at) - Vector(p)).to_track_quat("-Z", "Y").to_matrix().to_4x4(); cam.angle = math.radians(fov); f, b = shoot(); front += f; back += b
log(len(views), "views from outside: triangles seen from the front", int((front > 0).sum()), "from behind", int((back > 0).sum()))
# ---- from the driver's eyes: a panorama, the driver himself is not in the way
for o in driver: o.hide_render = True
r.use_persistent_data = False; cam.type = "PANO"; cam.panorama_type = "EQUIRECTANGULAR"; r.resolution_x, r.resolution_y = 6144, 3072; lon, lat = ((np.arange(6144) + .5) / 6144 - .5) * 360, (.5 - (np.arange(3072) + .5) / 3072) * 180; H = (lon[None] > -92) & (lon[None] < 64) & (lat[:, None] > -42) & (lat[:, None] < 24); hero = np.zeros(M, np.int64); rng = np.random.default_rng(1)
for j in range(7): co.matrix_world = Matrix.Translation(np.array([.25, -1.0, 1.24]) + (rng.uniform(-.03, .03, 3) if j else 0)) @ Matrix.Rotation(math.pi / 2, 4, "X"); f, b = shoot(H); hero += f + b
log("hero view: triangles", int((hero > 0).sum())); os.remove(path("views_tmp.exr")); np.savez(path("views.npz"), hero=hero, front=front, back=back)
c = np.bincount(obj, back * (back > 0), len(names))
for i in np.argsort(-c)[:45]: log(names[i], "pixels from behind", int(c[i]), "from the front", int(np.bincount(obj, front, len(names))[i]))
