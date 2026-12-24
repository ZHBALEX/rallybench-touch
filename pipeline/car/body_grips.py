"""How the right hand holds the gear knob and the handbrake: place and turn of the hand, elbow, finger angles. Car frame, metres; hand frame as in the film's driver_lib (x little finger, y finger tips, z back of the hand), millimetres.
Step 1 of in_body.py -> BUILD_DIR/car_in/body/grips.json. Needs FILM_DIR and BUILD_DIR."""
import sys, math, os, json
sys.dont_write_bytecode = True; CAR = os.environ['BUILD_DIR'] + '/car_in'; OUT = CAR + '/body'; os.makedirs(OUT, exist_ok=True); os.environ.setdefault('DRIVER_CACHE', OUT); sys.path.insert(0, os.environ['FILM_DIR'] + '/assets')
import numpy as np, driver_lib as D, hardpoints as hp
from scipy.optimize import least_squares
np.set_printoptions(precision=2, suppress=True, linewidth=190); nrm, rot, MM = D.nrm, D.rot, D.MM
TOOL = dict(shift=dict(pivot=np.array((0, .1550, .4320)), axis=nrm(np.array((0, .0680, .6880)) - np.array((0, .1550, .4320)))), brake=dict(pivot=np.array((-.0760, .1350, .4420)), axis=nrm(np.array((-.0850, .0470, .6720)) - np.array((-.0760, .1350, .4420)))))


def cyl(a, r, a0, a1, rad, k):
    """Upright cylinder with round edges: a = height, r = distance from the axis, all in mm."""
    q = np.stack([r - rad + k, np.abs(a - (a0 + a1) / 2) - (a1 - a0) / 2 + k], -1); return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - k


def sd_tool(name, p):
    """Distance (mm) of points in the car (m) to the lever with its knob or to the handbrake, both at rest."""
    t = TOOL[name]; q = (np.asarray(p, float) - t['pivot']) / MM; a = q @ t['axis']; r = np.linalg.norm(q - a[..., None] * t['axis'], axis=-1)
    if name == 'shift': return np.minimum(np.minimum(cyl(a, r, 248.8, 297.6, 16.6, 6.0), cyl(a, r, 238.0, 262.0, 10.6, 1.0)), cyl(a, r, -5, 250, 8.2, .5))
    w = nrm(np.cross(t['axis'], (1.0, 0, 0))); u = q @ w; x = q[..., 0] - (-2.4 + 0 * a); b = np.stack([np.abs(x) - 13.0, np.abs(u) - 15.0, np.abs(a - 60) - 86], -1); box = np.linalg.norm(np.maximum(b, 0), axis=-1) + np.minimum(b.max(-1), 0)
    return np.minimum(np.minimum(cyl(a, r, 134.0, 234.0, 15.0, 3.0), cyl(a, r, 230.0, 240.2, 11.9, 1.5)), box)


def arm(Rh, W, S, swivel):
    """Two bones from the shoulder to the wrist, like driver_lib.arm_pose."""
    d = W - S; L = np.linalg.norm(d); u = d / L; L_ = min(L, (D.L_UPPER + D.L_FORE) * .999); x = (D.L_UPPER ** 2 - D.L_FORE ** 2 + L_ ** 2) / (2 * L_); h = math.sqrt(max(0, D.L_UPPER ** 2 - x * x)); dn = nrm(np.array([0, 0, -1.0]) + u * u[2]); out = np.cross(dn, u); out = -out if out[0] < 0 else out
    ph = math.radians(swivel); e = dn * math.cos(ph) + out * math.sin(ph); hinge = out * math.cos(ph) - dn * math.sin(ph); E = S + u * x + e * h; f = nrm(W - E); up = nrm(E - S); Z = Rh[:, 2]; z = nrm(Z - f * (Z @ f)); tw = math.degrees(math.atan2(np.cross(hinge, z) @ f, hinge @ z)); q = Rh.T @ f
    return dict(S=S, E=E, W=W, Rh=Rh, hinge=hinge, f=f, up=up, twist=tw, ext=math.degrees(math.atan2(-q[2], q[1])), dev=math.degrees(math.atan2(-q[0], math.hypot(q[1], q[2]))), elbow=180 - math.degrees(math.acos(np.clip(up @ f, -1, 1))), reach=L, swivel=swivel)


S0 = np.array(hp.SHOULDER_R, float)
def frame(name, phi, be, ga, at, x0, ty=73.0, tz=-32.0):
    """Hand on a stick: turn about it, how oblique it lies in the palm, how far it leans out of the palm plane; at = height on the stick (mm) that lies in the hand at x0, ty, tz."""
    T = TOOL[name]['axis']; c = TOOL[name]['pivot'] + T * at * MM; b, g = math.radians(be), math.radians(ga); Th = np.array([-math.cos(b) * math.cos(g), math.sin(b) * math.cos(g), math.sin(g)])
    zh = nrm(np.array([0, 0, 1.0]) - Th * Th[2]); H = np.stack([Th, zh, np.cross(Th, zh)], 1); e = nrm(np.array([1.0, 0, 0]) - T * T[0]); n = rot(T, phi) @ e; Wd = np.stack([T, n, np.cross(T, n)], 1); R = Wd @ H.T; return R, c - R @ (np.array([x0, ty, tz]) * MM)


def natural(name, at, x0, ty, tz):
    """The easiest way to hold it: wrist, twist of the forearm, elbow, shoulder."""
    def f(v, full=False):
        phi, be, ga, sw, sx, sy, sz = v; R, W = frame(name, phi, be, ga, at, x0, ty, tz); q = arm(R, W, S0 + np.array((sx, sy, sz)) * MM, sw)
        return (q, R, W) if full else np.array([max(0, abs(q['ext'] - 15) - 8) / 8, max(0, abs(q['dev']) - 14) / 7, (q['twist'] - 30) / 45, (sw - 22) / 14, (be - 5) / 12, ga / 16, sx / 12, (sy - 8) / 15, sz / 12, max(0, q['reach'] - .56) * 100, max(0, .5 - q['reach']) * 60])
    s = min((least_squares(f, (p, 0, 0, 20, 0, 0, 0)) for p in (-60, -30, 0, 30)), key=lambda s: s.cost); q, R, W = f(s.x, True); return q, s.x


SQ = 1.2                                                                                         # mm, how far soft flesh and leather may be pressed in
def gaps(P, Rs, rr, sd, n=6):
    out = []
    for j in range(3):
        a, b = P[j], P[j + 1]
        if j == 2: b = b - Rs[2] @ np.array([0, rr[3], 0.0])
        s = np.linspace(.12, 1.0 if j == 2 else .88, n)[:, None]; q = a + (b - a) * s; out.append(sd(q) - (rr[j] + (rr[j + 1] - rr[j]) * s[:, 0]) - D.GLOVE_T)
    return np.array(out)
def seg(P, Rs, rr): return [(P[j], P[j + 1] - (Rs[2] @ np.array([0, rr[3], 0.0]) if j == 2 else 0), rr[j], rr[j + 1]) for j in range(3)]
def between(A, B, n=7):
    """Smallest distance between two chains of round cones."""
    s = np.linspace(0, 1, n)[:, None]; pa = np.concatenate([a + (b - a) * s for a, b, _, _ in A]); ra = np.concatenate([r + (q - r) * s[:, 0] for _, _, r, q in A]); pb = np.concatenate([a + (b - a) * s for a, b, _, _ in B]); rb = np.concatenate([r + (q - r) * s[:, 0] for _, _, r, q in B]); return (np.linalg.norm(pa[:, None] - pb[None], axis=2) - ra[:, None] - rb[None]).min()


AB = dict(index=-1.0, middle=-5.0, ring=-9.0, little=-13.0); PRIOR = dict(index=(-1, 52, 62, 30), middle=(-5, 56, 66, 34), ring=(-9, 58, 66, 36), little=(-13, 58, 60, 34)); WP = np.array([.045, .004, .004, .004])
def finger(name, sd, touch=(.5, .8, .9)):
    c = AB[name]; lo, hi, prior, cup = np.array([c - 5, 5, 5, 4.0]), np.array([c + 5, 95, 108, 75.0]), np.array(PRIOR[name], float), D.CUP_GRIP[name]
    def res(x): P, Rs = D.finger_chain(name, *x, cup=cup); g = gaps(P, Rs, D.RAD[name], sd); return np.concatenate([np.minimum(g + SQ, 0).ravel() * 2.5, np.maximum(g.min(1) + SQ * .6, 0) * np.array(touch), (x - prior) * WP, [(x[3] - .62 * x[2]) * .05]])
    s = min((least_squares(res, np.clip(prior * k, lo + .1, hi - .1), bounds=(lo, hi)) for k in (1, .7, 1.25)), key=lambda s: s.cost); P, Rs = D.finger_chain(name, *s.x, cup=cup); return s.x, gaps(P, Rs, D.RAD[name], sd).min(1), P, Rs


def thumb(sd, tip, others, prior=(38, 28, -35, 12, 24.0), lo=(5, -30, -90, -10, -25.0), hi=(85, 80, 80, 50, 50.0)):
    """tip = where the end of the thumb should lie (hand frame)."""
    lo, hi, prior = (np.array(v, float) for v in (lo, hi, prior)); tip = np.array(tip, float)
    def res(x):
        P, Rs = D.thumb_chain(*x); g = gaps(P, Rs, D.TH_RAD, sd); return np.concatenate([np.minimum(g[1:] + SQ, 0).ravel() * 2.5, np.minimum(g[0] + 3.5, 0) * 1.5, np.maximum(g[1:].min(1) + .6, 0) * np.array([.12, .9]), (P[3] - tip) * .10, (x - prior) * np.array([.03, .02, .012, .03, .02]) * .6, [min(0, between(seg(P, Rs, D.TH_RAD)[1:], o) - 2.0) * 1.5 for o in others]])
    s = min((least_squares(res, np.clip(np.array(p, float), lo + .1, hi - .1), bounds=(lo, hi)) for p in (prior, (50, 40, 0, 20, 30), (30, 10, 20, 10, 10), (60, 20, -60, 30, 10), (45, 50, 40, 30, 40))), key=lambda s: s.cost); P, Rs = D.thumb_chain(*s.x); return s.x, gaps(P, Rs, D.TH_RAD, sd).min(1), P, Rs, s.cost


HOLD = dict(shift=dict(at=268, x0=-8.0, ty=72.0, tz=-33.5, tip=(-50, 84, -40)), brake=dict(at=183, x0=0.0, ty=73.0, tz=-32.0, tip=(-46, 62, -58), hi=(85, 80, 80, 62, 72.0)))
def solve(name):
    h = HOLD[name]; q, x = natural(name, h['at'], h['x0'], h['ty'], h['tz']); R, W = q['Rh'], q['W']; sd = lambda p: sd_tool(name, W + (np.asarray(p, float) * MM) @ R.T); F, ch = {}, []
    print(name, 'turn %.0f oblique %.0f lean %.0f swivel %.0f shoulder %s | ext %.0f dev %.0f twist %.0f elbow %.0f reach %.3f | W %s E %s' % (x[0], x[1], x[2], x[3], np.round(x[4:]), q['ext'], q['dev'], q['twist'], q['elbow'], q['reach'], np.round(W * 1000), np.round(q['E'] * 1000)))
    for n in D.FINGERS: F[n], g, P, Rs = finger(n, sd); ch.append(seg(P, Rs, D.RAD[n])); print('  %-7s %s gap %s tip %s' % (n, F[n], g, P[3]))
    th, g, P, Rs, c = thumb(sd, h['tip'], ch[:2], **({'hi': h['hi']} if 'hi' in h else {})); print('  thumb   %s gap %s tip %s wanted %s to the index finger %.1f cost %.2f' % (th, g, P[3], h['tip'], between(seg(P, Rs, D.TH_RAD)[1:], ch[0]), c))
    pr = [p for p in D.hand_prims(F, th) if p[0] in (0, 5)]; a = np.random.default_rng(0).uniform((-80, -20, -90), (60, 140, 40), (200000, 3)); d = sd(a); k = np.abs(d) < 1; e = D.sd_prims(a[k], pr); print('  palm deepest in the tool %.1f mm at %s' % (e.min(), a[k][e.argmin()]))
    return dict(fingers={n: v.tolist() for n, v in F.items()}, thumb=th.tolist(), R=R.tolist(), W=W.tolist(), S=q['S'].tolist(), E=q['E'].tolist(), hinge=q['hinge'].tolist(), f=q['f'].tolist(), up=q['up'].tolist(), swivel=float(x[3]), twist=q['twist'], phi=180 - q['elbow'])


def main(): json.dump({n: solve(n) for n in ('shift', 'brake')}, open(OUT + '/grips.json', 'w'))
