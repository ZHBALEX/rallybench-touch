"""Skeleton of the whole driver. Every point has a chain and a number s along it: s = 2.3 -> 70 % bone 2, 30 % bone 3 of that chain.
  chains: 1 right arm, 2 left arm: 0 seat, 1 chest, 2 collar bone, 3 upper arm (does not roll), 4 upper arm at the elbow, 5 forearm, 6 forearm turned with the wrist, 7 hand
          3 right leg, 4 left leg: 0 seat, 1 thigh, 2 shin, 3 foot          5 neck: 0 seat, 1 chest, 2 head
All shapes are kept in the pose of the straight wheel; place = blend of the bones (pose now * pose at the straight wheel ^-1) times shape. The left arm is the mirror image of the right one at the opposite steering angle, as in the film."""
from body_grips import *
import driver_body as Y
import scipy.sparse as sp, scipy.sparse.linalg as sl, scipy.sparse.csgraph as cg
from scipy.spatial import cKDTree
ss = D.smoothstep; XC = D.XC; NB = 209592                                          # the first NB points of the jacket are the simulated cloth
MIR = np.diag([-1.0, 1, 1, 1]); MIR[0, 3] = 2 * XC
def mat(R, t): m = np.eye(4); m[:3, :3] = R; m[:3, 3] = t; return m
def move(t): return mat(np.eye(3), t)
def about(R, c, t=(0, 0, 0)): return mat(R, np.asarray(c) - R @ np.asarray(c) + np.asarray(t))
def turn(v): a = np.linalg.norm(v); return np.eye(3) if a < 1e-12 else rot(np.asarray(v) / a, math.degrees(a))
def between(a, b): v = np.cross(a, b); c = a @ b; K = np.array(((0, -v[2], v[1]), (v[2], 0, -v[0]), (-v[1], v[0], 0))); return np.eye(3) + K + K @ K / (1 + c)
def fr(y, z): return np.stack([np.cross(y, z), y, z], 1)
PELVIS = np.array((XC, -.350, .560)); NECK = np.array((XC, -.430, 1.012)); Q0 = D.arm_pose(0); UP0, H0_, SH0 = Q0['up'], Q0['hinge'], Q0['S']


def frames(q, C=np.eye(4)):
    """Frames of the five bones of the right arm. C = what the chest has done."""
    f, h, up = q['f'], q['hinge'], q['up']; Zh = q['Rh'][:, 2]; z = nrm(Zh - f * (Zh @ f)); B = C[:3, :3]; u0 = B @ UP0; return np.stack([mat(between(u0, up) @ B @ fr(UP0, H0_), q['S']), mat(fr(up, h), q['S']), mat(fr(f, h), q['E']), mat(fr(f, z), q['W']), mat(q['Rh'], q['W'])])
RINV = np.linalg.inv(frames(Q0))
def arm_chain(q, C=np.eye(4)):
    """What the eight bones of the right arm have done since the pose at the straight wheel."""
    s = np.linalg.inv(C)[:3] @ np.r_[q['S'], 1]; return np.concatenate([[np.eye(4), C, C @ move(s - SH0)], frames(q, C) @ RINV])
def mirror(M): return MIR @ M @ MIR
def film(a): return {1: arm_chain(D.arm_pose(a)), 2: mirror(arm_chain(D.arm_pose(-a)))}


# ---- legs. Pose of the film: right foot on the throttle, left foot on the clutch
LEG0 = {s: Y.leg_state(s) for s in (1, -1)}; FOOT0 = {s: Y.foot(s) for s in (1, -1)}
def leg_chain(s, F):
    """F = what the foot has done; the knee finds its place."""
    H, K, A = LEG0[s]; A1 = (F @ np.r_[A, 1])[:3]; pole = np.array([.10 * s, 0, 1.0]); lt, ls = np.linalg.norm(K - H), np.linalg.norm(A - K); d = A1 - H; L = min(np.linalg.norm(d), (lt + ls) * .9995); u = nrm(d); x = (lt ** 2 - ls ** 2 + L * L) / (2 * L); K1 = H + u * x + nrm(pole - u * (u @ pole)) * math.sqrt(max(lt ** 2 - x * x, 0))
    side = lambda a, b: nrm(np.cross(a, b)); g = lambda y, n: fr(y, nrm(n - y * (n @ y))); n0, n1 = side(K - H, A - K), side(K1 - H, A1 - K1); return np.stack([np.eye(4), mat(g(nrm(K1 - H), n1), H) @ np.linalg.inv(mat(g(nrm(K - H), n0), H)), mat(g(nrm(A1 - K1), n1), K1) @ np.linalg.inv(mat(g(nrm(A - K), n0), K)), F])


def blend(k, s, B):
    """k = chain, s = number, B = {chain: bones} -> matrix of every point."""
    A = np.zeros((6, 8, 4, 4)); A[:] = np.eye(4)
    for c, m in B.items(): A[c, :len(m)] = m; A[c, len(m):] = m[-1]
    i = np.minimum(s.astype(int), 6); f = (s - i)[:, None, None]; return A[k, i] * (1 - f) + A[k, i + 1] * f
def place(p, k, s, B): M = blend(k, s, B); return np.einsum('nij,nj->ni', M[:, :3, :3], p) + M[:, :3, 3]
def unplace(p, k, s, B): M = blend(k, s, B); return np.linalg.solve(M[:, :3, :3], (p - M[:, :3, 3])[:, :, None])[:, :, 0]


def harmonic(n, E, fixed, value):
    """Smoothest numbers on a net of edges with given values at some points."""
    w = np.ones(len(E)); A = sp.coo_matrix((np.r_[w, w], (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), (n, n)).tocsr(); Lp = sp.diags(np.asarray(A.sum(1)).ravel()) - A; free = np.flatnonzero(~fixed); x = value.copy(); b = -Lp[free][:, np.flatnonzero(fixed)] @ value[fixed]; x[free] = sl.spsolve(Lp[free][:, free].tocsc(), b); return x


def load():
    j = json.load(open(f'{CAR}/src_driver.json')); d = np.load(f'{CAR}/src_driver.npz'); return j, {k: d[k] for k in d.files if k in ('P', 'T', 'OBJ', 'A_rest', 'M_i', 'M', 'MAT') or k.startswith('follow_')}
LU = D.L_UPPER * Y.EASE_L; LF = D.L_FORE * Y.EASE_L
def spine(z): return ss(z, .575, .815)                                                                 # how much of the movement of the chest the trunk takes part in at this height


def weights(j, d):
    """-> chain and number of every point."""
    P = d['P'].astype(float); n = len(P); ch, s = np.zeros(n, 'i4'), np.zeros(n); ob = {o['name']: (i, o) for i, o in enumerate(j['objects'])}; rng_ = lambda nm: np.arange(ob[nm][1]['vfirst'], ob[nm][1]['vfirst'] + ob[nm][1]['vcount'])
    at = np.full(n, -1); at[d['M_i']] = np.arange(len(d['M_i'])); ang = j['angles']; pl = lambda i: np.concatenate([d['M'][ang.index(q)][at[i]] for q in (-60, 0, 60)], 1)
    # ---- gloves: by the place in the pattern of the leather (the left one is kept 370 mm away from the right one); threads, flanges and straps have no place there, they move with the leather next to them
    for c, sd in ((1, 'R'), (2, 'L')):
        for e in ('', '.in'):
            i = rng_(f'GLOVE_{sd}{e}'); y = d['A_rest'][i].astype(float) / MM; none = np.abs(y).max(1) < 1e-6; ch[i] = c; s[i] = 6 + ss(y[:, 1] - (370 if sd == 'L' else 0), -34, 16)
            if not e: leather = i[:45890]; tree = cKDTree(pl(leather)); assert not none[:45890].any()
            if none.any(): dd, k = tree.query(pl(i[none]), k=4, workers=-1); w = 1 / (dd + 1e-5); s[i[none]] = (s[leather][k] * w).sum(1) / w.sum(1)
    # ---- jacket: along the sleeve by the pattern, over the shoulder by the smoothest numbers on the net
    J = rng_('SUIT_JACKET'); a = J[0]; V = d['A_rest'][J[:NB]].astype(float); T = d['T'][d['OBJ'] == ob['SUIT_JACKET'][0]].astype(int) - a; T = T[(T < NB).all(1)]; E = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); base = spine(P[J[:NB], 2]); num, own = np.zeros(NB), np.where(V[:, 0] > XC, 1, 2)
    l = np.linalg.norm(V[E[:, 0]] - V[E[:, 1]], axis=1); G = sp.coo_matrix((l, (E[:, 0], E[:, 1])), (NB, NB)).tocsr()
    for c in (1, 2):
        v = V if c == 1 else D.mirror_pts(V); x = v[:, 0] - XC; t, _, _ = Y.arm_coords(v); on = (x > Y.X_ARM) & ((v[:, 2] > .70) | (x > .26)); cut = np.unique(E[on[E[:, 0]] != on[E[:, 1]]]); cut = cut[on[cut]]; far = cg.dijkstra(G, False, cut, min_only=True, limit=.35); far = np.where(np.isfinite(far), far, .35)
        w = np.clip(harmonic(NB, E, (~on & (far > .075)) | (on & (t > .135)), np.where(on, 1.0, 0.0)), 0, 1); q = np.where(on, 1.0, np.maximum(base, np.minimum(1, w * 6))) + 2 * w
        q = np.where(on & (t > .14), np.interp(t, [0, .14, LU - .065, LU - .064, LU + .058, LU + .06, LU + LF - .03], [3, 3, 4, 4, 5, 5, 6]), q); m = own == c; num[m] = q[m]
    ch[J[:NB]], s[J[:NB]] = own, num; tree = cKDTree(pl(J[:NB]))
    # seams, piping, patches and the inner layer: like the cloth they lie on, found by their places at three steering angles
    for i in (J[NB:], rng_('SUIT_JACKET.in')): dd, k = tree.query(pl(i), k=4, workers=-1); w = (1 / (dd + 1e-5)) * (own[k] == own[k[:, :1]]); ch[i] = own[k[:, 0]]; s[i] = (num[k] * w).sum(1) / w.sum(1)
    # ---- belts over the shoulders: from the slot in the seat over the chest to the buckle; neck device, plug, neck, leads
    for nm in ('HARNESS_SHOULDER', 'HARNESS_SHOULDER.in'): i = rng_(nm); ch[i] = 5; s[i] = np.where(P[i, 1] < -.44, ss(P[i, 1], -.575, -.490), spine(P[i, 2]))
    for nm in ('NECK_DEVICE', 'NECK_DEVICE.in', 'INTERCOM_PLUG'): i = rng_(nm); ch[i] = 5; s[i] = np.maximum(spine(P[i, 2]), 0)
    for nm in ('NECK_BALACLAVA', 'NECK_BALACLAVA.in'): i = rng_(nm); ch[i] = 5; s[i] = 1 + ss(P[i, 2], .985, 1.095)
    for nm in ('TETHER_R', 'TETHER_L', 'TETHER_R.in', 'INTERCOM_LEAD'): i = rng_(nm); ch[i] = 5; s[i] = 1 + d['follow_' + nm]
    # ---- legs
    for nm in ('SUIT_TROUSERS', 'SUIT_TROUSERS.in', 'BOOT_R', 'BOOT_L'):
        i = rng_(nm); p = P[i]; sd = np.where(p[:, 0] > XC, 1, -1) if 'TROUS' in nm else np.full(len(i), 1 if nm == 'BOOT_R' else -1); q = np.zeros(len(i))
        for c, sg in ((3, 1), (4, -1)):
            H, K, A = LEG0[sg]; u, f = nrm(K - H), nrm(A - K); m = sd == sg; r = p[m]; lt = np.linalg.norm(K - H); along = (r - H) @ u; b = (r - K) @ f; ch[i[m]] = c
            if 'TROUS' in nm: q[m] = ss(along + .35 * np.maximum(0, H[2] + .05 - r[:, 2]), .02, .19) + ss((b + (along - lt)) * .5, -.075, .075)
            else: h = (r - FOOT0[sg][0]) @ FOOT0[sg][2]; q[m] = 3 - ss(h, .070, .135)
        s[i] = q
    return ch, s


def code(ch, s): return (ch * 8192 + np.minimum(np.round(s * 1024), 8191)).astype('u2')
