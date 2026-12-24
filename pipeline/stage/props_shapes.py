"""Light versions of the roadside things of the film, plain numpy. Used twice: props_bake.py bakes the film's materials onto them, make_props.py builds the meshes of the game from them.

A Part is a piece of surface with one place in the atlas (its "island"). Three ways to describe a surface, told apart by R:
    R = 0   V is the surface
    R > 0   round and thin: V lies on the axis, surface = V + N * R. The game can widen it far away, so that a pole never gets thinner than a pixel
    R < 0   ribbon (tape): V lies on the middle line, surface = V + S * |R|, S = direction to the edge
U = place in the island, 0...1, v upwards."""
import numpy as np
import race as RACE

TAU = 2 * np.pi; unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


class Part:
    def __init__(s, island, V, N, U, F, R=None, S=None, W=None):
        n = len(V); s.island, s.V, s.N, s.U, s.F = island, np.asarray(V, float), unit(np.asarray(N, float)), np.asarray(U, float), np.asarray(F, int).reshape(-1, 3); s.R = np.zeros(n) if R is None else np.broadcast_to(np.asarray(R, float), (n,)).copy(); s.S = np.zeros((n, 3)) if S is None else np.asarray(S, float); s.W = np.zeros(n) if W is None else np.asarray(W, float)

    def moved(s, M):
        """The same part after the matrix M (4 x 4, no scaling)."""
        M = np.asarray(M, float); q = M[:3, :3]; return Part(s.island, s.V @ q.T + M[:3, 3], s.N @ q.T, s.U, s.F, s.R, s.S @ q.T, s.W)

    def surface(s): return s.V + s.N * np.maximum(s.R, 0)[:, None] + s.S * np.maximum(-s.R, 0)[:, None]


def frame(d):
    """Two directions square to d."""
    d = unit(np.asarray(d, float)); a = np.array([1.0, 0, 0]) if abs(d[0]) < .7 else np.array([0, 1.0, 0]); b = unit(np.cross(d, a)); return unit(np.cross(b, d)), b


def rod(island, P, r, v, k=8, u=(0, 1), turn=0.0, tip=None, tip_v=1.0, W=None):
    """Round stick along the points P (m, 3) with radii r (m) and v places along the island; tip = point that closes its end."""
    P = np.asarray(P, float); m = len(P); a, b = frame(P[-1] - P[0]); an = np.arange(k + 1) / k * TAU; ring = np.cos(an + turn)[:, None] * a + np.sin(an + turn)[:, None] * b; V = np.repeat(P, k + 1, 0); N = np.tile(ring, (m, 1)); U = np.stack([np.tile(u[0] + (u[1] - u[0]) * an / TAU, m), np.repeat(np.broadcast_to(v, (m,)), k + 1)], 1); R = np.repeat(np.broadcast_to(r, (m,)), k + 1); w = None if W is None else np.repeat(np.broadcast_to(W, (m,)), k + 1)
    i, j = np.meshgrid(np.arange(m - 1), np.arange(k), indexing="ij"); q = (i * (k + 1) + j).ravel(); F = np.concatenate([np.stack([q, q + 1, q + k + 2], 1), np.stack([q, q + k + 2, q + k + 1], 1)])
    if tip is not None: n = len(V); d = unit(P[-1] - P[0]); V = np.concatenate([V, np.repeat([tip], k, 0)]); N = np.concatenate([N, np.repeat([d], k, 0)]); U = np.concatenate([U, np.stack([u[0] + (u[1] - u[0]) * (np.arange(k) + .5) / k, np.full(k, tip_v)], 1)]); R = np.concatenate([R, np.zeros(k)]); w = None if w is None else np.concatenate([w, np.full(k, w[-1])]); e = (m - 1) * (k + 1) + np.arange(k); F = np.concatenate([F, np.stack([e, e + 1, n + np.arange(k)], 1)])
    return Part(island, V, N, U, F, R, W=w)


def disc(island, P2, centre, ax, ay, rect):
    """Flat convex outline P2 (n, 2) in the plane spanned by ax, ay; rect = (x0, y0, x1, y1) of the island. Front = ax x ay."""
    P2 = np.asarray(P2, float); c = P2.mean(0); Q = np.concatenate([[c], P2]); ax, ay = np.asarray(ax, float), np.asarray(ay, float); V = np.asarray(centre, float) + Q[:, :1] * ax + Q[:, 1:] * ay; U = (Q - rect[:2]) / (np.array(rect[2:]) - rect[:2]); n = len(P2); j = np.arange(n); F = np.stack([0 * j, 1 + j, 1 + (j + 1) % n], 1)
    a = P2 - c; cross = np.roll(a, -1, 0); s = np.sign((a[:, 0] * cross[:, 1] - a[:, 1] * cross[:, 0]).sum()); F = F if s > 0 else F[:, ::-1]; return Part(island, V, np.repeat([np.cross(ax, ay)], n + 1, 0), U, F)


def strip(island, A, B, N, u, v=(0, 1)):
    """Band between two rows of points (n, 3). u = places along it, N (n, 3)."""
    n = len(A); u = np.broadcast_to(u, (n,)); V = np.concatenate([A, B]); U = np.concatenate([np.stack([u, np.full(n, float(v[0]))], 1), np.stack([u, np.full(n, float(v[1]))], 1)]); i = np.arange(n - 1); F = np.concatenate([np.stack([i, i + 1, i + n + 1], 1), np.stack([i, i + n + 1, i + n], 1)]); V = np.asarray(V, float); NN = np.concatenate([N, N])
    g = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); w = (g * NN[F].sum(1)).sum(1) < 0; F[w] = F[w][:, ::-1]; return Part(island, V, NN, U, F)


def rrect(w, h, r, n, cx=0.0, cy=0.0): return [(cx + sx * (w / 2 - r) + r * np.cos(np.radians(a0 + 90 * i / n)), cy + sy * (h / 2 - r) + r * np.sin(np.radians(a0 + 90 * i / n))) for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for i in range(n + 1)]


def round_poly(P, r, n):
    P = np.asarray(P, float); out = []
    for i, p in enumerate(P):
        a, b = unit(P[i - 1] - p), unit(P[(i + 1) % len(P)] - p); ang = np.arccos(a @ b); t = r / np.tan(ang / 2); c = p + unit(a + b) * (r / np.sin(ang / 2)); s, e = p + a * t - c, p + b * t - c; w = np.arccos(unit(s) @ unit(e)); out += [c + (s * np.sin((1 - j / n) * w) + e * np.sin(j / n * w)) / np.sin(w) for j in range(n + 1)]
    return np.array(out)


X, Y, Z = np.eye(3)
# ================================================================ things, in their own space as in props.py (x = across, -y = front, z = up, 0 = ground)
def post(lod=0):
    """White marker post: 105 x 35 mm, 1 m high, top corners rounded."""
    n = 3 if not lod else 1; o = np.array([p for p in rrect(.105, 1.05, .02, n, 0, .475)]); top = o[:2 * (n + 1)]; O = np.concatenate([top, [(-.0525, -.05), (.0525, -.05)]]); box = (-.0525, -.05, .0525, 1.0); y = .0175; out = [disc("post_front", O, (0, -y, 0), X, Z, box), disc("post_back", O * [-1, 1], (0, y, 0), -X, Z, box)]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(top, axis=0), axis=1))]); an = np.concatenate([np.linspace(0, 90, n + 1), np.linspace(90, 180, n + 1)]); N = np.stack([np.cos(np.radians(an)), 0 * an, np.sin(np.radians(an))], 1); P = np.stack([top[:, 0], 0 * an, top[:, 1]], 1); out.append(strip("post_top", P - [0, y, 0], P + [0, y, 0], N, L / L[-1]))
    for s in (1, -1): A = np.array([[s * .0525, 0, -.05], [s * .0525, 0, .98]]); out.append(strip("post_side", A - [0, y * s, 0], A + [0, y * s, 0], np.repeat([[s, 0, 0.0]], 2, 0), (0, 1)))          # u runs up the post: the island lies on its side
    return out


def board(kind, lod=0):
    """Yellow arrow board on two wooden legs."""
    o = np.array(rrect(.62, .46, .025, 3 if not lod else 1)); box = (-.31, -.23, .31, .23); c = (0, 0, .95); out = [disc("board_right" if kind > 0 else "board_left", o, np.add(c, (0, -.0035, 0)), X, Z, box), disc("board_back", o * [-1, 1], np.add(c, (0, .003, 0)), -X, Z, box)]
    if not lod: P = np.stack([o[:, 0], 0 * o[:, 0], o[:, 1]], 1); P = np.concatenate([P, P[:1]]); N = unit(P); out.append(strip("board_back", P + c - np.array([0, .0035, 0]), P + c + np.array([0, .003, 0]), N, .02, (.45, .55)))
    for x in (-.2, .2): out += leg(x)
    return out


def leg(x):
    a, b = .0175, .011; C = [(-a, -b), (a, -b), (a, b), (-a, b), (-a, -b)]; per = np.array([0, .035, .057, .092, .114]) / .114; out = []
    for i in range(4): p, q = np.array(C[i]), np.array(C[i + 1]); n = unit(np.array([(q - p)[1], -(q - p)[0], 0.0])); A = np.array([[x + p[0], .016 + p[1], z] for z in (-.175, 1.175)]); B = np.array([[x + q[0], .016 + q[1], z] for z in (-.175, 1.175)]); s = strip("board_leg", A, B, np.repeat([n], 2, 0), (0, 1)); s.U = np.stack([np.concatenate([[per[i]] * 2, [per[i + 1]] * 2]), np.tile([0, 1.0], 2)], 1); out.append(s)
    t = disc("board_leg", np.array(C[:4]), (x, .016, 1.175), X, Y, (-1, -1, 1, 1)); t.U = .5 + .1 * (t.U - .5); t.U[:, 1] += .3; out.append(t); return out


def sign(kind, lod=0):
    H = 1.72 if kind == "moose" else 1.55; f = -.0014; k = 14 if not lod else 5; out = [rod("sign_tube", [(0, .036, -.15), (0, .036, H + .62)], .030, [1 - (H + .77) / 2.49, 1], k, tip=(0, .036, H + .63), tip_v=1.0)]
    if kind == "moose": q = .98; o = round_poly([(-.50 * q, -.289 * q), (.50 * q, -.289 * q), (0, .577 * q)], .065 * q, 4 if not lod else 2); box = SIGN_BOX; c = np.array([0, 0, H + .30])
    else: o = np.array(rrect(.56, .56, .035, 3 if not lod else 1)); box = (-.28, -.28, .28, .28); c = np.array([0, 0, H + .32])
    out += [disc("sign_" + kind, o, c + [0, f, 0], X, Z, box), disc("sign_moose_back" if kind == "moose" else "sign_back", o * [-1, 1], c + [0, .0055, 0], -X, Z, box if kind != "moose" else (-box[2], box[1], -box[0], box[3]))]
    if not lod: P = np.stack([o[:, 0], 0 * o[:, 0], o[:, 1]], 1); P = np.concatenate([P, P[:1]]); out.append(strip(out[-1].island, P + c + [0, f, 0], P + c + [0, .0055, 0], unit(P), .5, (.06, .08)))
    return out


def race(kind, lod=0):
    """Board of the stage (race.py), built like the road signs."""
    k = 14 if not lod else 5; o = np.array(rrect(RACE.WIDTH, RACE.WIDTH, .045, 3 if not lod else 1)); h = RACE.WIDTH / 2; box = (-h, -h, h, h); c = np.array([0, 0, RACE.LOW + h]); out = [rod("sign_tube", [(0, .036, -.15), (0, .036, RACE.TOP)], .030, [1 - (RACE.TOP + .15) / 2.49, 1], k, tip=(0, .036, RACE.TOP + .01), tip_v=1.0), disc("race_" + kind, o, c + [0, -.0014, 0], X, Z, box), disc("sign_back", o * [-1, 1], c + [0, .0055, 0], -X, Z, box)]
    if not lod: P = np.stack([o[:, 0], 0 * o[:, 0], o[:, 1]], 1); P = np.concatenate([P, P[:1]]); out.append(strip("sign_back", P + c + [0, -.0014, 0], P + c + [0, .0055, 0], unit(P), .5, (.06, .08)))
    return out


SIGN_BOX = (-.444, -.2834, .444, .5022)                                                     # the moose triangle after rounding its corners
CANE, RED, WOOD = 1.70, .64, 1.45                                                          # lengths of the islands of snow pole (cane, red top) and fence post, metres


def fence_post(h, island, k=10, turn=0.0, lod=0):
    """Round wooden post, 0.12 m of it in the ground. The island is stretched to the height h; its last 3 % are the top."""
    z = np.array([-.12, h - .02, h]) if not lod else np.array([-.12, h - .01]); r = np.array([.0518, .050, .040]) if not lod else np.array([.0518, .046]); return rod(island, np.stack([0 * z, 0 * z, z], 1), r, (z + .12) / (h + .12) * .97, k, turn=turn, tip=(0, 0, h + .008), tip_v=1.0)


def stake(island, k=6, u0=0.0): z = np.array([-.1, 1.15]); return rod(island, np.stack([0 * z, 0 * z, z], 1), (.014, .013), (.05, .9), k, u=(u0, u0 + .27), tip=(0, 0, 1.16), tip_v=.91)


def pole(h, top, b0, bow, lod=0):
    """Snow pole: cane, red top, reflecting band."""
    k = 8 if not lod else 4; bend = lambda z: np.stack([bow[0] * (z / h) ** 2, bow[1] * (z / h) ** 2, z], 1); zc = np.linspace(-.12, top, 5 if not lod else 3); zr = np.linspace(top - .01, h, 3 if not lod else 2); out = [rod("pole_cane", bend(zc), .0125, np.maximum(zc + .05, 0) / CANE, k), rod("pole_red", bend(zr), .0135, (zr - top + .01) / RED, k, tip=bend(np.array([h + .003]))[0], tip_v=(h - top + .01) / RED)]
    zb = np.array([b0, b0 + .10]); out.append(rod("pole_band", bend(zb), .0146, (0, 1), k)); return out


def crease_normals(V, F, angle=38):
    """One vertex per corner; normals smooth across edges flatter than the angle. Returns V, N, F."""
    g = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); n = unit(g); lim = np.cos(np.radians(angle)); use = [[] for _ in range(len(V))]
    for i, f in enumerate(F):
        for q in f: use[q].append(i)
    N = np.array([[sum((g[j] for j in use[q] if n[i] @ n[j] > lim), np.zeros(3)) for q in f] for i, f in enumerate(F)]); return V[F].reshape(-1, 3), unit(N).reshape(-1, 3), np.arange(F.size).reshape(-1, 3)


HEAD = dict(culvert_front=((0, -1, 0), 0, 1, 2, -1), culvert_back=((0, 1, 0), 0, -1, 2, -1), culvert_top=((0, 0, 1), 0, 1, 1, 1), culvert_left=((-1, 0, 0), 1, -1, 2, -1), culvert_right=((1, 0, 0), 1, 1, 2, -1))          # direction, axis for u and its sign, axis for v
HEAD_BOX = dict(culvert_front=(-.80, -.85, .80, .095), culvert_back=(-.80, -.85, .80, .095), culvert_top=(-.80, -.16, .80, .16), culvert_left=(-.16, -.85, .16, .095), culvert_right=(-.16, -.85, .16, .095))


def head(V, F):
    """Concrete head of a culvert (thinned out mesh of the film): split into five views."""
    V, N, F = crease_normals(np.asarray(V, float), np.asarray(F, int)); g = unit(np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])); names = list(HEAD); D = np.array([HEAD[n][0] for n in names], float); best = (g @ D.T).argmax(1); down = g[:, 2] < -.75; out = []
    for i, n in enumerate(names):
        f = F[(best == i) & ~down]
        if not len(f): continue
        u, idx = np.unique(f, return_inverse=True); _, au, su, av, _ = HEAD[n]; x0, y0, x1, y1 = HEAD_BOX[n]; P = np.stack([V[u][:, au] * su, V[u][:, av]], 1); out.append(Part(n, V[u], N[u], (P - (x0, y0)) / (x1 - x0, y1 - y0), idx.reshape(-1, 3)))
    return out


def pipe():
    k = 18; y = np.array([-.17, -.09]); P = np.stack([0 * y, y, 0 * y - .33], 1); a = rod("culvert_pipe", P, .21, (.5, .5), k); a.U[:] = .5; b = rod("culvert_pipe", P, .204, (.5, .5), k); b.V, b.R = b.surface(), 0 * b.R; b.N = -b.N; b.F = b.F[:, ::-1]; b.U[:] = .5; a.V, a.R = a.surface(), 0 * a.R; an = np.arange(k) / k * TAU
    c = disc("culvert_hole", np.stack([.206 * np.cos(an), .206 * np.sin(an)], 1), (0, -.121, -.33), X, Z, (-1, -1, 1, 1)); c.U[:] = .5; return [a, b, c]


def log(rings, k, m, end):
    """rings (9, 26, 3) of the film's log -> k corners, m rings, two ends."""
    R0 = np.asarray(rings, float); an = np.arange(k) / k * 26; i0 = np.floor(an).astype(int); t = (an - i0)[:, None]; Q = R0[:, i0] * (1 - t) + R0[:, (i0 + 1) % 26] * t; Q = Q[np.round(np.linspace(0, 8, m)).astype(int)]; c = Q.mean(1); axis = unit(c[-1] - c[0]); rad = np.linalg.norm(Q[0] - c[0], axis=1).mean()
    Q = np.concatenate([Q, Q[:, :1]], 1); N = unit(Q - c[:, None]); u = np.arange(k + 1) / k * TAU * rad / BARK[0]; y = np.linspace(0, 1, m) * np.linalg.norm(c[-1] - c[0]) / BARK[1]; U = np.stack([np.tile(u, m), np.repeat(y, k + 1)], 1); i, j = np.meshgrid(np.arange(m - 1), np.arange(k), indexing="ij"); q = (i * (k + 1) + j).ravel(); F = np.concatenate([np.stack([q, q + 1, q + k + 2], 1), np.stack([q, q + k + 2, q + k + 1], 1)]); V = Q.reshape(-1, 3); NN = N.reshape(-1, 3)
    w = (np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]) * NN[F].sum(1)).sum(1) < 0; F[w] = F[w][:, ::-1]; out = [Part("bark", V, NN, U, F)]
    for e, d in ((0, -axis), (m - 1, axis)):
        P = Q[e, :k]; ax = unit(P[0] - c[e]); ay = np.cross(d, ax); r = np.linalg.norm(P - c[e], axis=1).mean(); q2 = np.stack([(P - c[e]) @ ax, (P - c[e]) @ ay], 1); g = disc(end, q2, c[e], ax, ay, (-r * 1.06,) * 2 + (r * 1.06,) * 2); out.append(g)
    return out


BARK = (1.07, 3.75)                                                                        # size of the bark island in metres: round the log, along it


def bearer(y, k=10):
    """Thin log under the stack, closed at both ends; the film shows it in one plain brown."""
    a = rod("bearer", [[-2.3, y, .06], [2.3, y, .06]], (.07, .065), .5, k, u=(.5, .5)); a.V, a.R = a.surface(), 0 * a.R; an = np.arange(k) / k * TAU; out = [a]
    for x, r in ((-2.3, .07), (2.3, .065)): q = disc("bearer", np.stack([r * np.cos(an), r * np.sin(an)], 1), (x, y, .06), Y * np.sign(x), Z, (-1, -1, 1, 1)); q.U[:] = .5; out.append(q)
    return out


TAPE = 1.4                                                                                 # metres of tape in the atlas; its pattern repeats every 0.2 m


def tape(V, length, seg=1):
    """One span from stake to stake. V (52, 3) as in the film: lower and upper edge of 26 places; length (26) = metres along it; seg = how many places one piece spans."""
    V = np.asarray(V, float).reshape(-1, 2, 3); i = np.arange(0, len(V), seg); V, L = V[i], np.asarray(length)[i]; t = i / 25; mid = V.mean(1); side = unit(V[:, 1] - V[:, 0]); half = np.linalg.norm(V[:, 1] - V[:, 0], axis=1) / 2; d = unit(np.gradient(mid, axis=0)); N = unit(np.cross(d, side)); P, NN, U, R, S, W, F = [], [], [], [], [], [], []
    for a in range(len(V) - 1):
        o = np.floor(L[a] / .2) * .2; n = len(P)
        for b in (a, a + 1):
            for e in (0, 1): P.append(mid[b]); NN.append(N[b]); U.append(((L[b] - o) / TAPE, e)); R.append(-half[b]); S.append(side[b] * (2 * e - 1)); W.append(t[b])
        F += [(n, n + 1, n + 3), (n, n + 3, n + 2)]
    return Part("tape", P, NN, U, F, R, S, W)


def wire(P, W, k=3): return rod("wire", P, .0016, .5, k, u=(.5, .5), W=W)


# island -> size in metres, texels per metre
ISLANDS = dict(post_front=(.105, 1.05, 600), post_back=(.105, 1.05, 600), post_side=(1.03, .035, 600), post_top=(.128, .035, 600), board_right=(.62, .46, 1000), board_left=(.62, .46, 1000), board_back=(.62, .46, 300), board_leg=(.114, 1.35, 300),
               sign_moose=(.888, .7856, 800), sign_moose_back=(.888, .7856, 240), sign_pass=(.56, .56, 900), sign_bend=(.56, .56, 900), sign_back=(.56, .56, 240), sign_tube=(.1885, 2.49, 200), pole_cane=(.0785, CANE, 480), pole_red=(.0848, RED, 480), pole_band=(.0917, .10, 480),
               wood_0=(.33, WOOD, 400), wood_1=(.33, WOOD, 400), wood_2=(.33, WOOD, 400), wood_3=(.33, WOOD, 400), culvert_front=(1.60, .945, 340), culvert_back=(1.60, .945, 340), culvert_top=(1.60, .32, 340), culvert_left=(.32, .945, 340), culvert_right=(.32, .945, 340),
               bark=(*BARK, 270), end_0=(.25, .25, 640), end_1=(.25, .25, 640), end_2=(.25, .25, 640), end_3=(.25, .25, 640), tape=(TAPE, .07, 720), wire=(.016, .016, 1000), culvert_pipe=(.016, .016, 1000), culvert_hole=(.016, .016, 1000), bearer=(.016, .016, 1000), **{f"race_{k}": (RACE.WIDTH, RACE.WIDTH, 500) for k in ("start", "ahead", "finish", "stop")})
def pixels(name): w, h, d = ISLANDS[name]; return max(8, int(round(w * d / 4)) * 4), max(8, int(round(h * d / 4)) * 4)
