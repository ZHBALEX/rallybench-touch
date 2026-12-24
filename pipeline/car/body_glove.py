"""Shapes of the right glove off the steering wheel: open hand, fist on the gear knob, fist on the handbrake. Cloth simulation of the film (driver_cloth), started from the film's own glove on the rim.
Step 2 of in_body.py -> BUILD_DIR/car_in/body/glove_sim.npz"""
import time; from body_grips import *
import driver_glove as G, driver_cloth as DC
ss = D.smoothstep
def tris(Q): return np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])
def vnormals(P, T):
    n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); return nrm(np.stack([sum(np.bincount(T[:, k], n[:, i], len(P)) for k in range(3)) for i in range(3)], 1))


def film_glove():
    """Pattern, quads and shape on the rim (hand frame, m) of the simulated leather; and all points of the finished glove."""
    j = json.load(open(f'{CAR}/src_driver.json')); d = np.load(f'{CAR}/src_driver.npz'); o = {o['name']: (i, o) for i, o in enumerate(j['objects'])}; i, g = o['GLOVE_R']; a, n = g['vfirst'], g['vcount']; T = d['T'][d['OBJ'] == i].astype(int) - a; nv = 45890
    t = T[(T < nv).all(1)]; q0, q1 = t[0::2], t[1::2]; assert len(q0) == len(q1); ok = (q0[:, 0] == q1[:, 0]) & (q0[:, 2] == q1[:, 1]); Q = np.stack([q0[:, 0], q0[:, 1], q0[:, 2], q1[:, 2]], 1)
    if not ok.all():                                                                            # the other diagonal: (a b d) (b c d)
        for r0 in range(3):
            for r1 in range(3):
                u, v = np.roll(q0, r0, 1), np.roll(q1, r1, 1); k = ~ok & (u[:, 0] == v[:, 0]) & (u[:, 2] == v[:, 1]); Q[k] = np.stack([u[k, 0], u[k, 1], u[k, 2], v[k, 2]], 1); ok |= k
    assert ok.all(), (~ok).sum(); R0, t0 = D.hand_pose(0); hand = lambda p: (p.astype(float) - t0) @ R0; V = d['A_rest'][a:a + nv].astype(float) / MM; i2, g2 = o['GLOVE_R.in']
    return V, Q, hand(d['P'][a:a + n]), hand(d['P'][g2['vfirst']:g2['vfirst'] + g2['vcount']]), T, d['T'][d['OBJ'] == i2].astype(int) - g2['vfirst'], d, j


def lift_of(V, Q):
    """How far the finished surface stands above the simulated one (padding, knit, seams), metres: same formula as driver_glove.build."""
    T = tris(Q); N0 = vnormals(V, T); x, y, z = V.T; seam = G.outline_seam(); ds, at = G.dist_line(V, seam); pan = G.sd_poly(V[:, :2], G.chaikin(G.PANEL)); knit = np.where(N0[:, 2] > .02, -pan, -9.0); knit = np.clip(np.maximum(knit, np.minimum(y + 28.0, -2.5 - y)), -9, 9); h, dc = G.ribs(x, y); pad = h * (pan < -1.0) * (N0[:, 2] > 0)
    e = 0.0021 * pad - 0.00035 * np.exp(-(dc / 1.0) ** 2) * (pan < -1) * (N0[:, 2] > 0) * (y > 14); e += 0.00045 * ss(-knit, -.7, .5) * (y > -28) - 0.00045 * np.exp(-(ds / 1.3) ** 2); edge = y - G.Y_CUFF; e += 0.0007 * ss(-edge, -10.5, -9.0) + 0.0005 * ss(-np.abs(y + 29.5), -2.6, -1.6); return e, seam, ds, at


def grid_of(sd, h=1.0):
    """Lever in the frame of the closed hand -> samples for the solver (m)."""
    lo, hi = np.array((-80.0, 20, -85)), np.array((130.0, 125, 12)); n = np.round((hi - lo) / h).astype(int) + 1; g = np.stack(np.meshgrid(*[lo[i] + np.arange(n[i]) * h for i in range(3)], indexing='ij'), -1); return (sd(g.reshape(-1, 3)).reshape(n) * MM).astype(np.float32), lo * MM, h * MM


OPEN = dict(index=(4, 20, 27, 16), middle=(-1, 23, 30, 18), ring=(-6, 25, 31, 18), little=(-13, 24, 28, 16)); OPEN_TH = (46.0, 14.0, -32.0, 12.0, 14.0)
def main():
    V, Q, P0, P0in, Tg, Tin, _, _ = film_glove(); nv = len(V); T = tris(Q); lift, seam, vs, at = lift_of(V, Q); BP = P0[:nv]; X0 = BP - vnormals(BP, T) * lift[:, None]; print('points', nv, 'quads', len(Q), 'surface above the simulated leather: %.2f .. %.2f mm' % (lift.min() * 1e3, lift.max() * 1e3))
    gr = json.load(open(OUT + '/grips.json')); FR, TR = D.hand_joints(0); A = D.arm_pose(0); rng = np.random.default_rng(1)
    X = V * MM; y0 = V[:, 1]; kc = ss(-y0, 28, 40)[:, None]; kh = ss(y0, -4, 6)[:, None]; from driver_suit import crease_noise
    X = X + (crease_noise(X, Q, .00125, 6, (.011, .034), 60) - X) * kc + (crease_noise(X, Q, .00030, 7, (.006, .016), 60) - X) * kh
    P = D.hand_prims(G.REST, G.REST_TH, cup=0.0) + G.forearm_prims(np.array([0, 1.0, 0]), None)
    dd = np.stack([np.min([np.linalg.norm(V - (p[1] + np.clip(((V - p[1]) @ (p[2] - p[1])) / max(1e-9, (p[2] - p[1]) @ (p[2] - p[1])), 0, 1)[:, None] * (p[2] - p[1])), axis=1) - p[3] for p in P if p[0] == g], axis=0) for g in range(6)], 1); own = dd.argmin(1); own[dd[:, 1:].min(1) > dd[:, 0] - 1.0] = 0; ST = nrm(np.gradient(seam, axis=0))
    def edge_scale(E, mid, d):
        y = mid[:, 1] / MM; hoop = np.clip(1.4 * (1 - np.abs(d[:, 1])) - 0.1, 0, 1); w = np.clip(G.shirr(y), 0, 1); he = G.hem(y) * hoop; L = 1 - 0.20 * w * hoop - 0.21 * he; ds = 0.5 * (vs[E[:, 0]] + vs[E[:, 1]]); par = np.abs((d * ST[np.clip(np.round(at[E[:, 0]]).astype(int), 0, len(ST) - 1)]).sum(1)); q = np.exp(-(ds / 1.1) ** 2) * np.clip(par * 1.5 - 0.5, 0, 1); L = L * (1 - 0.09 * q); return L * (1 + 0.006 * rng.normal(size=len(L))), 1 + 8.0 * w * hoop + 6.0 * he + 4.0 * q
    def bend_scale(mid): y = mid[:, 1] / MM; ds, _ = G.dist_line(mid / MM, seam[::2]); return np.where(y < G.Y_CUFF + 12, 3.0, np.where(y < -27, 0.28, np.where(y < -4, 0.5, .8))) * (1 + 3.0 * np.exp(-(ds / 1.5) ** 2))
    c = DC.Cloth(X0, Q, rho=0.6, mscale=100, Y=1800.0, B=2e-5, dt=5e-4, damp=4.0, th=0.0012, off=0.0014, mu=0.45, yield_=0.25, creep=0.004, edge_scale=edge_scale, bend_scale=bend_scale, rest=X, vmax=1.2); c.own[:] = own; c.offo[:] = 0.0009
    c.body([p[0] for p in P], [[p[3] * MM, p[4] * MM] for p in P], np.array([7, 3.5, 3.5, 3.5, 3.5, 4]) * MM, 6 * MM); c.wheel(0.15, 0.7); t0 = time.time()
    rim = dict(F=FR, T=TR, q=A['Rh'].T @ A['f'], g=A['Rh'].T @ (0, 0, -.0981), cup=1.0); away = dict(F=OPEN, T=OPEN_TH, q=nrm(np.array([.06, 1, -.16])), g=np.array((0, 0, -.0981)), cup=.35)
    held = {k: dict(F=gr[k]['fingers'], T=gr[k]['thumb'], q=np.array(gr[k]['R']).T @ gr[k]['f'], g=np.array(gr[k]['R']).T @ (0, 0, -.0981), cup=1.0) for k in gr}
    def mix(a, b, t): return dict(F={n: G.lerp(a['F'][n], b['F'][n], t) for n in D.FINGERS}, T=G.lerp(a['T'], b['T'], t), q=nrm(a['q'] * (1 - t) + b['q'] * t), g=a['g'] * (1 - t) + b['g'] * t, cup=a['cup'] * (1 - t) + b['cup'] * t)
    def fr(p, n, wheel=None): c.c.g = DC.V3(*p['g']); c.frame(n, G.pack(D.hand_prims(p['F'], p['T'], cup=p['cup']) + G.forearm_prims(p['q'], None)), wheel)
    def off(X): return np.sqrt(((X - X0) ** 2).sum(1)) * 1e3
    for i in range(24): fr(rim, 24, G.wheel_matrix(0, 0))
    e = off(c.x); print('settled on the rim %.1f s; away from the film: median %.2f, 95 %% %.2f, most %.2f mm; hand only: 95 %% %.2f' % (time.time() - t0, np.median(e), np.percentile(e, 95), e.max(), np.percentile(e[y0 > 0], 95))); res = dict(rim=c.x.copy())
    for i in range(61): t = i / 60; fr(mix(rim, away, ss(t, 0, .9)), 24, G.wheel_matrix(0, 45 * ss(t, 0, .8)))
    c.c.wheel = 0
    for i in range(20): fr(away, 24)
    res['open'] = c.x.copy(); print('open %.1f s' % (time.time() - t0)); half = None
    for k in ('shift', 'brake'):
        R, W = np.array(gr[k]['R']), np.array(gr[k]['W']); g, lo, h = grid_of(lambda p: sd_tool(k, W + (p * MM) @ R.T)); M = lambda up: np.concatenate([np.eye(3), (-lo + np.array((0, 0, up * MM)))[:, None]], 1); c.grid(g, M(45), h, .00015, .7)
        for i in range(81): t = i / 80; c.gm[:] = M(45 * (1 - ss(t, .1, .55))).ravel(); fr(mix(away, held[k], ss(t, .25, 1)), 24)
        for i in range(24): fr(held[k], 24)
        res[k] = c.x.copy(); print(k, '%.1f s' % (time.time() - t0))
        for i in range(61): t = i / 60; c.gm[:] = M(45 * ss(t, .1, .8)).ravel(); fr(mix(held[k], away, ss(t, 0, .8)), 24)
        c.c.ngr = 0
        for i in range(12): fr(away, 24)
        res['open_after_' + k] = c.x.copy()
    np.savez(OUT + '/glove_sim.npz', V=V, Q=Q, lift=lift, BP=BP, X0=X0, own=own, **res); print('done %.1f s' % (time.time() - t0))
