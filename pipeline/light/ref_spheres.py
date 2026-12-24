"""White balls in the film's forest, rendered with Cycles, for test/light.html?view=spheres (Blender, graphics card).
   ... --python pipeline/light/ref_spheres.py -- [spp=1024] [size=144]     -> BUILD_DIR/light/spheres.npz: per place the picture (h, w, 3), camera, centre, s, d, height; and cell (h, w, 3): the ball if it stood at many places of the same cell of the volume at once"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import stage_scene as T, numpy as np, bpy
from stage_scene import R, log
from grid import Grid

PLACES = [("start straight, road", 30, 0, 1.2), ("verge, left", 150, -4.6, .6), ("bend R64, road", 236, .8, 1.2), ("dark spruce wood, left", 352, -12, 1.5), ("dark spruce wood, right", 372, 16, .5), ("road in the dark wood", 400, 0, 1.2), ("bend R74, inside", 470, -9, 2.5),
          ("field", 590, 12, 1.0), ("edge of the field, high", 560, 30, 5.0), ("hairpin, road", 842, 1, 1.2), ("hairpin, inside", 842, -13, 1.5), ("deep wood, at the crowns", 965, 11, 7.0), ("jump, road", 1238, 0, 1.2), ("behind the jump, left", 1264, -20, 10.0), ("open road near the end", 1480, -1, .4), ("finish, right verge", 1560, 5, 1.2)]
RADIUS, DIST, FOV = .12, 1.0, 20.0                                                                      # metres, metres from the camera, degrees


def main():
    o = T.options(); spp, n = int(o.get("spp", 1024)), int(o.get("size", 144)); S = T.build(); g = T.Ground(); names = [p[0] for p in PLACES]; s, d, h = (np.array([p[i] for p in PLACES], float) for i in (1, 2, 3)); xy = R.xy(s, d); P = np.concatenate([xy, (g(s, d, xy) + h)[:, None]], 1); ahead = np.concatenate([R.ahead(s), np.zeros((len(s), 1))], 1); right = np.concatenate([R.right(s), np.zeros((len(s), 1))], 1)
    # the picture: camera one metre behind the ball, looking along the road
    cd = bpy.data.cameras.new("CAM"); cam = bpy.data.objects.new("CAM", cd); S.collection.objects.link(cam); S.camera = cam; cd.sensor_fit = "HORIZONTAL"; cd.angle = np.radians(FOV); cd.clip_start = .02; cd.clip_end = 5000; S.render.resolution_x = S.render.resolution_y = n; S.render.resolution_percentage = 100; S.render.film_transparent = False; S.view_settings.view_transform = "Raw"
    i = S.render.image_settings; i.media_type = "IMAGE"; i.file_format = "OPEN_EXR"; i.color_depth = "32"; import mathutils; bpy.ops.mesh.primitive_uv_sphere_add(segments=96, ring_count=48, radius=RADIUS); ball = bpy.context.object; ball.name = "BALL"; [setattr(p, "use_smooth", True) for p in ball.data.polygons]
    m = bpy.data.materials.new("BALL"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); b, q = nt.nodes.new("ShaderNodeBsdfDiffuse"), nt.nodes.new("ShaderNodeOutputMaterial"); b.inputs[0].default_value = (.8, .8, .8, 1); nt.links.new(b.outputs[0], q.inputs[0]); ball.data.materials.append(m); T.hide(ball); ball.visible_camera = True; pics = []
    from OpenImageIO import ImageBuf
    for k in range(len(P)):
        ball.location = P[k]; cam.matrix_world = mathutils.Matrix([[right[k][0], 0, -ahead[k][0], P[k][0] - ahead[k][0] * DIST], [right[k][1], 0, -ahead[k][1], P[k][1] - ahead[k][1] * DIST], [0, 1, 0, P[k][2]], [0, 0, 0, 1]]); T.cycles(spp); f = os.path.join(T.OUT, "ball.exr"); S.render.filepath = f; bpy.ops.render.render(write_still=True); pics.append(ImageBuf(f).get_pixels()[..., :3].astype(np.float32)); log(names[k], pics[-1][n // 2, n // 2])
    os.remove(f); ball.hide_render = True
    # the same ball spread over the cell: every pixel is lit at its own place of the cell, 48 times
    G = Grid(); x, y = np.meshgrid((np.arange(n) + .5) / n * 2 - 1, 1 - (np.arange(n) + .5) / n * 2); t = np.tan(np.radians(FOV / 2)); D = np.stack([x * t, y * t, np.ones_like(x)], -1); D /= np.linalg.norm(D, axis=-1, keepdims=True); bq = -D[..., 2] * DIST; disc = bq ** 2 - (DIST ** 2 - RADIUS ** 2); hit = disc > 0; hp = D * (-bq - np.sqrt(np.maximum(disc, 0)))[..., None]; N = (hp - [0, 0, DIST]) / RADIUS; N = N[hit]; r = np.random.default_rng(2); rep = int(o.get("rep", 48)); cell = np.full((len(P), n, n, 3), np.nan, np.float32); T.cycles(64); allP, allN = [], []
    for k in range(len(P)):
        w = N[:, 0:1] * right[k] + N[:, 1:2] * [0, 0, 1] + N[:, 2:3] * ahead[k]; j = G.index(s[k:k + 1], d[k:k + 1], h[k:k + 1])[0]; u = r.random((len(w) * rep, 3)) + r.random((len(w) * rep, 3)) - 1; a, b, c = G.inverse(np.clip(j + u, [0, 0, 0], np.array(G.shape) - 1)); c = np.where(j[2] + u[:, 2] < 0, .15 * (1 + j[2] + u[:, 2]), c); pxy = R.xy(a, b); allP.append(np.concatenate([pxy, (g(a, b, pxy) + np.maximum(c, .03))[:, None]], 1)); allN.append(np.tile(w, (rep, 1)))
    Q, M = np.concatenate(allP), np.concatenate(allN); ok = np.isfinite(Q).all(1); Q[~ok] = P[0]; ob, w, ht = T.probes(Q, M, .012); E = T.bake(ob, w, ht).reshape(-1, 3)[:len(Q)].astype(np.float64); T.remove(ob); E[~ok | (E.max(1) < 2e-4)] = np.nan; E = E.reshape(len(P), rep, -1, 3); E = np.nanmean(E, 1)
    for k in range(len(P)): cell[k][hit] = E[k] * .8
    np.savez(os.path.join(T.OUT, "spheres.npz"), names=np.array(names), s=s, d=d, h=h, P=P, ahead=ahead, right=right, pic=np.stack(pics), cell=cell, radius=RADIUS, dist=DIST, fov=FOV); log("saved")


main()
