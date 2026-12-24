"""Shapes of the set `under`, part 1: the front behind the bumper, the brackets of the lamp pod (see under_build.py)."""
from under_kit import *

BEAM_Z = .485
SIDES = ((1, np.eye(4)), (-1, MIRROR))


def beam_y(x):
    """Front of the crash beam: 3-5 cm behind the bumper, with two old knocks in it."""
    return 1.957 - .105 * x * x - .012 * np.exp(-((x + .235) / .040) ** 2) - .007 * np.exp(-((x - .315) / .028) ** 2)


def nose(k):
    with k.on(draw="nose", den=1.2): beam(k); coolers(k); tubes(k); [crush_can(k, M) for _, M in SIDES]; [front_panel(k, s, M) for s, M in SIDES]; [duct(k, s > 0, M) for s, M in SIDES]; lock_panel(k); cables(k); rests(k)


def beam(k):
    """Closed section 4 cm deep; its ends are pressed flat and bend back round the corners."""
    x = np.array([0, .06, .12, .17, .20, .235, .27, .295, .315, .335, .36, .41, .46, .51, .56]); x = np.concatenate([-x[:0:-1], x]); y = beam_y(x); end = [(.027, -.007, .94, 1), (.050, -.021, .76, .98), (.067, -.042, .50, .94), (.077, -.066, .30, .89), (.082, -.090, .22, .85)]; L = [(-x[-1] - a, y[0] + b, c, h) for a, b, c, h in end[::-1]] + [(a, b, 1, 1) for a, b in zip(x, y)] + [(x[-1] + a, y[-1] + b, c, h) for a, b, c, h in end]; p = np.array([(a, b, 0) for a, b, _, _ in L]); n = np.cross((0, 0, 1), unit(np.gradient(p, axis=0)))
    ring = bent([(-.040, 0), (-.040, -.042), (0, -.042), (0, -.021), (-.009, -.012), (-.009, .012), (0, .021), (0, .042), (-.040, .042), (-.040, 0)], [0, .004, .006, .003, .003, .003, .003, .006, .004, 0], 2)[::-1]; P = np.array([q + n[i] * (ring[:, :1] * L[i][2]) + np.array([0, 0, 1]) * (ring[:, 1:] * L[i][3]) + (0, 0, BEAM_Z) for i, q in enumerate(p)]); far = [0, 2, 5, 9, 13, 16, 19, 23, 27, 31, 34, 36, 38]
    with k.on(mat="beam", den=1.75, look=dict(mud=.42, wear=.9)), k.one():
        b = k.grid(P, fi=[i for i in far if i < len(P)], fj=[0, 2, 5, 9, 12, 16, 19, len(ring) - 1]); out = np.sign(np.dot(np.cross(P[20, 11] - P[19, 11], P[19, 12] - P[19, 11]), (0, 1, 0)))
        assert out > 0
        for i, w in ((0, -1), (-1, 1)): v, f = fill(ring[:-1] * (L[i][2], L[i][3]), step=None); k.add(p[i] + n[i] * v[:, :1] + np.array([0, 0, 1]) * v[:, 1:] + (0, 0, BEAM_Z), v, f, toward=(w * .3, -1, 0))
    on = lambda q, z=0.0, h=0.0: (q, float(beam_y(np.float64(q))) + h, BEAM_Z + z)
    for q in (-.52, -.3, -.19, -.08, .08, .19, .3, .52): k.mark(b, "hole", on(q, 0, -.009), r=.012 if abs(q) > .4 else .016, rim=.004)
    for q in np.arange(-.54, .55, .054): [k.mark(b, "spot", on(q + .012 * np.sin(q * 40), z), r=.0032) for z in (.032, -.032)]
    for q0, z0, q1, z1, w in ((-.17, .033, -.02, .024, .004), (.47, -.030, .57, -.018, .007), (.20, .037, .34, .034, .005), (-.275, .036, -.195, .030, .010), (-.36, -.029, -.24, -.034, .006), (.05, -.027, .13, -.032, .005), (-.565, .024, -.49, .031, .006)): k.mark(b, "scratch", [on(q0, z0), on(q1, z1)], width=w)
    for q in (-.60, .60): k.mark(b, "weld", [(q, 1.905, BEAM_Z - .034), (q, 1.905, BEAM_Z + .034)], width=.006)
    # bracket of the bumper: torn, with the bolt and a rest of the bumper's ear in it
    for s, M in SIDES:
        with k.on(at=M @ shift(.42, on(s * .42)[1], BEAM_Z), mat="galv", look=dict(mud=.35, rust=.7)):
            f = k.box((-.036, 0, -.036), (.036, .003, .036), .001); [k.bolt((q, .003, z), (0, 1, 0), .015, .007, .010) for q, z in ((-.024, .024), (.024, -.024), (.024, .024))]; k.mark(f, "hole", (-.024, .003, -.024), r=.0055, rim=.002)
            for q in (-.021, .021):
                with k.on(at=shift(q, .003) @ turn((0, 0, 1), 9 * s if q > 0 else -4)): ear(k)
            if s > 0: k.tube([(-.034, .019, .002), (.036, .021, 0)], .0042, 6, smooth=False, mat="bolt", far=False); k.bolt((-.03, .019, .002), (-1, 0, 0), .0145, .007); k.box((-.012, .010, -.013), (.013, .031, .011), .004, mat="plastic", far=False)
            else: k.tube([(.024, .020, 0), (.040, .022, -.004)], .0042, 6, smooth=False, mat="bolt", caps=(0, 1), far=False)


def crush_can(k, M):
    """Box with pressed folds between the beam and the bolted flange of the chassis leg."""
    with k.on(at=M, mat="galv", look=dict(mud=.5, rust=.6)):
        y = [1.785, 1.799, 1.805, 1.817, 1.823, 1.835, 1.841, 1.853, 1.859, 1.871, 1.896]; k.sweep([(.477, a, BEAM_Z) for a in y], rounded(.088, .076, .012, 2), up=(0, 0, 1), scale=[1, 1, .89, .89, 1, 1, .89, .89, 1, 1, 1], crease=40, fi=(0, 10), fj=(0, 3, 6, 9, 12))
        k.box((.414, 1.777, .433), (.540, 1.785, .530), .002, look=dict(wear=.6)); [k.bolt((a, 1.785, z), (0, 1, 0), .017, .008, .011) for a in (.425, .529) for z in (.445, .518)]
        k.box((.398, 1.60, .447), (.472, 1.777, .523), .008, (0, 0), mat="white")


def ear(k):
    """Ear of a bracket in the plane x = 0, pointing forward."""
    with k.on(at=frame((-.0015, 0, 0), (0, 1, 0), (1, 0, 0))): k.prism([(0, -.019), (.024, -.015), (.030, 0), (.023, .016), (0, .019)], 0, .003, .0007)


def coolers(k):
    # radiator: core between two tanks, a rail above and below
    with k.on(look=dict(mud=.45)):
        c = k.sheet([(-.386, .384), (.386, .384), (.386, .616), (-.386, .616)], step=.055, warp=lambda q: np.column_stack([q[:, 0], np.full(len(q), 1.852), q[:, 1]]), mat="rad_core", den=.9, toward=(0, 1, 0))
        k.sheet([(-.386, .384), (.386, .384), (.386, .616), (-.386, .616)], step=.09, warp=lambda q: np.column_stack([-q[:, 0], np.full(len(q), 1.827), q[:, 1]]), mat="rad_core", den=.5, toward=(0, -1, 0))
        [k.box((-.39, 1.823, z), (.39, 1.856, z + .013), .003, (0, 0), mat="black") for z in (.372, .615)]
        for s, M in SIDES:
            with k.on(at=M): t = k.box((.385, 1.820, .368), (.428, 1.859, .634), .008, mat="tank", den=1.0); [k.mark(t, "bead", [(.39 + .034 * a, 1.859, z) for a in (0, 1)], width=.007, h=.0015) for z in np.linspace(.39, .612, 8)]
        with k.on(at=shift(-.406, 1.84, .634), mat="alu"): k.lathe([(.017, 0), (.017, .008), (.023, .008), (.0245, .017), (.021, .02), (0, .02)], 14, 6)
        k.tube([(-.406, 1.822, .585), (-.406, 1.795, .585)], .0185, 10, smooth=False, mat="tank"); k.tube([(.406, 1.822, .42), (.406, 1.79, .42)], .0185, 10, smooth=False, mat="tank")
    # intercooler: bars and fins between two cast tanks
    with k.on(look=dict(mud=.5)):
        y1 = 1.907; c = k.sheet([(-.316, .295), (.316, .295), (.316, .437), (-.316, .437)], step=.05, warp=lambda q: np.column_stack([q[:, 0], np.full(len(q), y1), q[:, 1]]), mat="ic_core", den=1.15, toward=(0, 1, 0)); leaves(k, c, y1)
        for z, up in ((.437, 1), (.295, -1)): k.sheet([(-.316, 1.862), (.316, 1.862), (.316, y1), (-.316, y1)], step=.06, warp=lambda q, z=z: np.column_stack([q, np.full(len(q), z)]), mat="alu", den=.7, look=dict(mud=.7), toward=(0, 0, up))
        for s, M in SIDES:
            with k.on(at=M, mat="cast"):
                t = k.prism([(.312, 1.860), (.345, 1.860), (.362, 1.868), (.369, 1.885), (.362, 1.902), (.345, 1.911), (.312, 1.911)], .289, .443, .005); k.mark(t, "weld", [(.3165, 1.911, .292), (.3165, 1.911, .440)], width=.007); k.mark(t, "bead", [(.338, 1.911, .305), (.338, 1.911, .428)], width=.008, h=.0015)
                k.tube([(.362, 1.885, .335), (.388, 1.885, .335)], .0265, 12, smooth=False, mat="alu"); q = [(.376, 1.885, .335), (.408, 1.884, .335), (.429, 1.868, .336), (.433, 1.83, .338), (.432, 1.77, .345), (.424, 1.71, .356)]; k.tube(q, .0305, 12, mat="hose_blue" if s > 0 else "hose", step=.045); k.clamp((.386, 1.885, .335), (1, 0, 0), .0305, screw=(0, .3, 1)); k.clamp((.4245, 1.7135, .3552), (-.1, -1, .15), .0305, screw=(-.2, 0, 1))
                k.tube([(.424, 1.72, .354), (.405, 1.62, .385), (.36, 1.53, .43)], .0275, 10, mat="alu", step=.06)
                [k.box((.285, 1.90, z), (.309, 1.918, z + .012), .002, mat="zinc", far=False) for z in (.280, .440)]


def leaves(k, c, y):
    g = np.random.default_rng(5)
    for q, z, r, a, tone in ((-.21, .318, .021, 30, 0), (.115, .305, .017, 100, 1), (.262, .345, .013, 200, 2), (-.06, .385, .010, 260, 1)): k.mark(c, "leaf", (q, y, z), r=r, angle=a, tone=tone)


def tubes(k):
    """Tube frame under the beam, struts, the mount of the tow eye, air guide and front edge of the sump guard."""
    x = np.linspace(-.60, .60, 21); y = np.interp(np.abs(x), [0, .25, .5, .6], [1.929, 1.925, 1.906, 1.888]); prof = bent([(0, .2665), (-.012, .2645), (-.10, .249)], [0, .004, 0], 2); g = k.sweep(np.stack([x, y, 0 * x], 1), prof, fixed=True, closed=False, fi=range(0, 21, 4), mat="plastic", look=dict(mud=.9), toward=(0, 0, 1), den=.9); [k.mark(g, "bead", [(q, 1.905 - .09 * q * q, .262), (q, 1.842 - .09 * q * q, .252)], width=.009, h=.003) for q in np.linspace(-.54, .54, 13)]
    with k.on(mat="black", look=dict(mud=.7, wear=.8)):
        half = [(.0, 1.932, .272), (.25, 1.928, .272), (.50, 1.910, .272), (.605, 1.892, .274), (.672, 1.842, .280), (.70, 1.76, .288), (.708, 1.655, .295)]; line = [(-a, b, c) for a, b, c in half[:0:-1]] + half; low = k.tube(line, .0155, 10, step=.06); k.mark(low, "scratch", [(-.2, 1.944, .276), (.02, 1.947, .272)], width=.01)
        for s, M in SIDES:
            with k.on(at=M):
                k.tube([(.402, 1.919, .282), (.404, 1.905, .447)], .0115, 8, smooth=False, step=.06);
                p = k.box((.2485, 1.913, .278), (.2545, 1.943, .452), .001); [k.mark(p, "weld", [(.2485 if s < 0 else .2545, 1.916, z), (.2485 if s < 0 else .2545, 1.94, z)], width=.006) for z in (.287, .446)]
                if s > 0: k.box((.2545, 1.912, .306), (.2572, 1.946, .354), .0008); [k.bolt((.2545 + .0125, y, z), (1, 0, 0), .015, .008, .010) for y, z in ((1.921, .321), (1.921, .339))]
        # rubbing strip on the edge of the sump guard with its bolts, brackets to the tube
        with k.on(mat="alu", look=dict(mud=.8, wear=1.0)):
            g = k.sweep([(q, 1.929, .2525) for q in np.linspace(-.362, .362, 14)], bent([(-.035, -.002), (0, -.007), (.008, 0), (.002, .0075), (-.04, .001)], [0, .004, .004, .003, 0], 2), fixed=True, closed=False, fi=range(0, 14, 3), toward=(0, 1, .3))
            for q in (-.31, -.16, 0, .16, .31): k.box((q - .014, 1.905, .254), (q + .014, 1.922, .268), .002, mat="zinc", far=False); k.bolt((q, 1.914, .268), (0, 0, 1), .014, .006)


def front_panel(k, s, M):
    """Below the head lamp: inner front panel in body colour with its bolts, stay of the wing, liner; washer bottle and horn on the left, oil cooler on the right."""
    face = lambda q, d=0.0: np.column_stack([q[:, 0], np.interp(q[:, 0], [.456, .60, .69, .745, .784], [1.842, 1.827, 1.806, 1.783, 1.754]) - .10 * np.clip(.50 - q[:, 1], 0, 1) - d, q[:, 1]]); on = lambda x, z: tuple(face(np.array([(x, z)]))[0])
    with k.on(at=M, mat="white", den=1.5, look=dict(mud=.45, dust=.3, wear=1.0, rust=.5)):
        p = k.pressed(soft([(.456, .437), (.650, .437), (.662, .345), (.684, .322), (.764, .322), (.784, .345), (.784, .529), (.456, .529)], [.006, .012, .014, .014, .014, .014, .012, .006]), face, .016, .005, step=.055, toward=(0, 1, 0))
        k.mark(p, "bead", [on(.478, .455), on(.560, .455), on(.636, .455)], width=.014, h=.004); k.mark(p, "bead", [on(.700, .345), on(.760, .345)], width=.012, h=.003); k.mark(p, "seam", [on(.668, .345), on(.668, .43), on(.668, .524)], width=.004, h=.002)
        for x, z, r in ((.497, .497, .011), (.600, .493, .013), (.725, .502, .007), (.690, .462, .009), (.771, .425, .008)): k.mark(p, "hole", on(x, z), r=r, rim=.003)
        for x in (.476, .520, .564, .626): k.mark(p, "spot", on(x, .519), r=.003)
        for x, z in ((.548, .508), (.654, .505), (.768, .512), (.768, .358)): k.bolt(on(x, z), (0, 1, 0), .0155, .008, .011)
        z = np.linspace(.335, .526, 4); side = k.grid(np.stack([np.column_stack([np.full(4, x), np.full(4, y), z]) for x, y in ((.784, 1.738), (.790, 1.70), (.795, 1.665), (.797, 1.659), (.808, 1.657))], 1), fj=(0, 2, 4), toward=(1, 0, 0)); k.mark(side, "bead", [(.787, 1.70, .365), (.787, 1.70, .495)], width=.012, h=.003); k.mark(side, "hole", (.794, 1.675, .43), r=.007, rim=.002)          # side towards the wheel
        for z in (.36, .43, .50): k.bolt((.803, 1.658, z), (0, 1, 0), .012, .004)
    with k.on(at=M, mat="plastic", look=dict(mud=.35)):
        # housing of the head lamp
        with k.on(at=frame((0, 0, 0), (1, 0, 0), (0, -1, 0))): k.prism([(.450, .5445), (.662, .5445), (.662, .667), (.450, .667)], -1.884, -1.770, .010, (0, 1), den=.85)
        with k.on(at=frame((.556, 1.770, .605), (1, 0, 0), (0, -1, 0))): k.lathe([(.042, 0), (.042, .010), (.036, .014), (.012, .014), (.012, .026), (0, .026)], 16, 8, den=.8)
        k.tube([(.556, 1.752, .605), (.545, 1.735, .64), (.50, 1.72, .665), (.452, 1.70, .675)], .0045, 5, mat="tape", far=False)
    with k.on(at=M, mat="galv", look=dict(mud=.6, rust=.8)):
        # stay of the wing and what is left of the bumper's side mount
        k.sweep([(.806, 1.655, .492), (.806, 1.70, .505), (.806, 1.752, .5285)], rounded(.028, .003, .001, 1)); k.box((.788, 1.738, .5305), (.824, 1.768, .5335), .0008, far=False); k.bolt((.806, 1.752, .5305), (0, 0, -1), .015, .008, .010)
        k.box((.842, 1.66, .505), (.868, 1.69, .531), .002, mat="plastic", far=False); k.bolt((.853, 1.688, .518), (.35, 1, 0), .014, .008, .010)
    if s > 0: oil_cooler(k)
    else: horn(k); bottle(k)


def oil_cooler(k):
    with k.on(at=shift(.726, 1.838, .423) @ turn((0, 0, 1), -12), look=dict(mud=.55)):
        k.sheet([(-.045, -.070), (.045, -.070), (.045, .070), (-.045, .070)], step=.05, warp=lambda q: np.column_stack([q[:, 0], np.zeros(len(q)), q[:, 1]]), mat="oil_core", den=1.2, toward=(0, 1, 0))
        for z, up in ((.070, 1), (-.070, -1)): k.sheet([(-.045, -.038), (.045, -.038), (.045, 0), (-.045, 0)], step=.07, warp=lambda q, z=z: np.column_stack([q, np.full(len(q), z)]), mat="black", den=.7, toward=(0, 0, up))
        [k.box((a, -.040, -.075), (b, .003, .075), .003, mat="black", look=dict(wear=.8)) for a, b in ((-.060, -.044), (.044, .060))]; [k.box((q - .009, -.060, z), (q + .009, -.004, z + .003), .0008, mat="galv", far=False) for q in (-.03, .03) for z in (.0755,)]
        for q, m in ((-.052, "fit_blue"), (.052, "fit_red")): k.tube([(q, .002, -.052), (q, .016, -.052)], .0095, 6, smooth=False, mat=m, far=False); k.tube([(q, .014, -.052), (q, .030, -.055), (q - .004, .034, -.074), (q - .012, .020, -.094), (q - .03, -.03, -.104), (q - .075, -.12, -.098)], .0080, 7, mat="braid", step=.045)


def horn(k):
    with k.on(at=frame((-.772, 1.818, .468), (1, 0, 0), (-.22, 1, .02)), look=dict(mud=.5, wear=.6)):
        k.lathe([(.010, -.026), (.027, -.024), (.036, -.011), (.0400, 0), (.0400, .006), (.037, .009)], 18, 8, mat="black"); c = k.lathe([(.037, .009), (.031, .013), (.012, .013), (.010, .018), (0, .018)], 18, 8, mat="black"); k.mark(c, "grille", (0, 0, .013), r=.031)
    k.box((-.783, 1.770, .470), (-.763, 1.796, .473), .0008, mat="galv", far=False); k.wire([(-.765, 1.795, .455), (-.752, 1.80, .425), (-.758, 1.785, .400), (-.79, 1.74, .39)], .003, "wire_black")


def bottle(k):
    """Washer bottle in front of the panel."""
    with k.on(mat="bottle", look=dict(mud=.62, liquid=.395)):
        b = k.prism(rounded(.076, .070, .018, 2, (-.700, 1.829)), .318, .476, .006); k.mark(b, "bead", [(-.728, 1.864, .350), (-.672, 1.864, .350)], width=.008, h=.002)
        with k.on(at=shift(-.706, 1.826, .476)): k.lathe([(.019, 0), (.019, .014)], 12, 6); k.lathe([(.0235, .014), (.0235, .028), (.019, .032), (0, .032)], 14, 6, mat="cap_blue")
        with k.on(mat="galv", look=dict(rust=.5)): r = rounded(.0785, .0725, .019, 2, (-.700, 1.829)); r = np.vstack([r, r[:1]]); k.grid(np.stack([np.column_stack([r, np.full(len(r), z)]) for z in (.424, .438)], 1), far=False); k.bolt((-.700, 1.8655, .431), (0, 1, 0), .012, .006)
        k.tube([(-.728, 1.812, .345), (-.745, 1.80, .340), (-.750, 1.775, .37), (-.735, 1.72, .46)], .0045, 5, mat="rubber", far=False)


def duct(k, guard, M):
    """Black plastic duct with ribs in front of the wheel; the hose of the brake starts in it. The wire against stones is lost on the left."""
    with k.on(at=M, mat="plastic", look=dict(mud=.65)):
        ring = rounded(.186, .160, .030, 3); c = np.array([.561, .3515]); s, y = [1.0, 1.0], [1.874, 1.862]
        for a in (1.858, 1.822, 1.786, 1.750, 1.714): y += [a, a - .022, a - .024, a - .034]; s += [.945, .945, 1.0, 1.0]
        k.sweep([(c[0], q, c[1]) for q in y], ring, up=(0, 0, 1), scale=s, fi=(0, 5, 13, 21), fj=(0, 3, 6, 9, 12, 15, 16), crease=48, den=.95)
        r = np.vstack([ring, ring[:1]]); at = lambda f, q: np.column_stack([c[0] + r[:, 0] * f, np.full(len(r), q), c[1] + r[:, 1] * f]); g = k.grid(np.stack([at(1.0, 1.874), at(1.0, 1.8755), at(.90, 1.8755), at(.89, 1.873), at(.84, 1.815)], 1), fj=(0, 1, 2, 4), toward=(0, 1, 0)); a = np.arctan2(r[:, 1], r[:, 0]); tip = lambda q, y: np.column_stack([c[0] + q * np.cos(a), np.full(len(r), y), c[1] + q * np.sin(a)]); k.grid(np.stack([at(.84, 1.815), at(.70, 1.795), tip(.043, 1.780), tip(.0385, 1.772), tip(.0385, 1.720)], 1), toward=(0, 1, 0), fj=(0, 2, 4), mat="splash", look=dict(mud=1.0, dust=.9));
        [k.bolt((c[0] + a * .083, 1.8755, c[1] + b * .070), (0, 1, 0), .010, .004) for a in (-1, 1) for b in (-1, 1)]
        if guard: k.sheet(rounded(.166, .142, .024, 2, c), step=.05, warp=lambda q: np.column_stack([q[:, 0], 1.872 - .012 * np.exp(-((q[:, 0] - .53) ** 2 + (q[:, 1] - .33) ** 2) / .0011), q[:, 1]]), mat="mesh", den=1.7, look=dict(mud=.8), toward=(0, 1, 0))


def lock_panel(k):
    """The panel over the radiator that carries the bonnet's lock and pins."""
    with k.on(mat="white", look=dict(mud=.45, dust=.7)):
        prof = bent([(.0, .649), (-.040, .649), (-.047, .641), (-.103, .641), (-.103, .606)], [0, .004, .004, .006, 0], 2); x = np.linspace(-.447, .447, 17); c = k.sweep(np.stack([x, 1.902 - .06 * x * x, 0 * x], 1), prof, fixed=True, closed=False, fi=range(0, 17, 2), toward=(0, 0, 1))
        for q in np.linspace(-.41, .41, 10): k.mark(c, "spot", (q, 1.888, .649), r=.003)
        for q in (-.33, -.2, .2, .33): k.mark(c, "hole", (q, 1.826, .641), r=.013, rim=.003)
        k.mark(c, "label", (-.055, 1.826, .641), size=(.105, .034), text="KUEHLER|MAX 1.4 BAR", ink=(.02, .02, .02), paper=(.72, .55, .08))
        for s, M in SIDES:
            with k.on(at=M):
                k.box((.505, 1.742, .640), (.556, 1.772, .6435), .001, mat="zinc", far=False)
                with k.on(at=shift(.53, 1.757, .6435), mat="steel", far=False): k.lathe([(.012, 0), (.012, .006), (.0055, .006), (.0055, .055), (.003, .060), (0, .060)], 10, 0)
        with k.on(mat="zinc"): l = k.box((-.03, 1.862, .6495), (.03, 1.892, .656), .002); k.box((-.012, 1.868, .656), (.012, 1.886, .667), .003, mat="steel", far=False)


def cables(k):
    """Looms that end where bumper and lamps were torn off."""
    y = beam_y; k.tube([(-.62, 1.79, .532), (-.52, 1.875, .5335), (-.36, 1.898, .534), (-.12, 1.905, .534), (.1, 1.905, .534), (.3, 1.90, .534), (.45, 1.88, .5325)], .0062, 6, mat="tape")
    for q in (-.44, -.27, -.05, .18, .36): k.clamp((q, 1.9 - .03 * abs(q) ** 2 - (.012 if abs(q) > .4 else -.004), .534), (1, .05, 0), .0064, .005, mat="tie", screw=(0, 0, 1))
    k.wire([(-.52, 1.875, .533), (-.58, 1.885, .522), (-.66, 1.862, .528), (-.712, 1.825, .5445)], .0034, "tape"); k.wire([(.45, 1.88, .5325), (.56, 1.862, .5405), (.66, 1.85, .535), (.712, 1.825, .5445)], .0034, "tape")
    # torn plug of the lamps in the bumper on the left, bare ends on the right
    k.tube([(-.36, 1.898, .534), (-.345, 1.886, .515), (-.338, 1.884, .465), (-.334, 1.914, .434), (-.33, 1.934, .405)], .0042, 5, mat="tape"); k.ends((-.33, 1.934, .405), (.05, .05, -1), ("wire_red", "wire_black", "wire_white"), .012, .03, 3, True)
    k.tube([(.3, 1.90, .534), (.315, 1.886, .515), (.322, 1.884, .465), (.328, 1.914, .434), (.336, 1.938, .40), (.34, 1.942, .372)], .0042, 5, mat="tape"); k.ends((.34, 1.942, .372), (.12, .10, -1), ("wire_red", "wire_blue", "wire_yellow", "wire_black"), .022, .055, 7)


def rests(k):
    """What the bumper leaves behind: clips in the holes, strips of its white skin under two bolts."""
    for q, t in ((-.3, 1), (.19, 0), (.52, 1), (-.08, 0)):
        with k.on(at=frame((q, float(beam_y(np.float64(q))) - .009, BEAM_Z), (1, 0, 0), (.06, 1, -.10 if t else .05)), mat="plastic", far=False, look=dict(mud=.3)): r = .013 if abs(q) > .4 else .0165; k.lathe([(r, -.001), (r, .003), (r * .62, .0045), (r * .45, .004)], 10, 0); k.lathe([(.0052, .004), (.0048, .013 + .004 * t), (0, .0115 + .006 * t)], 6, 0, mat="plastic_torn", inside=False)
    rag(k, frame((-.420 - .024, float(beam_y(np.float64(-.42))) + .0035, BEAM_Z + .024), (-1, 0, 0), (0, 1, 0)), .031, .062, 6.0, 3)
    rag(k, frame((.853, 1.6975, .518), (-1, 0, 0), (.35, 1, 0)), .029, .050, 5.0, 8)


def rag(k, M, w, l, curl, seed):
    """Piece of the bumper's skin that a bolt at the origin of its place has kept: w wide, torn off l below the bolt, bending away."""
    g = np.random.default_rng(seed); n = 7; end = [(w * (.5 - i / n) + .0012 * g.standard_normal(), -l + (.0045 if i % 2 else -.0035) * (.4 + g.random()) + .012 * i / n) for i in range(n + 1)]; edge = lambda x: [(x * (1 + .10 * g.standard_normal()), y) for y in np.linspace(.013, .018 - l, 5)]; o = np.array(edge(-w / 2)[::-1] + edge(w / 2) + end); bend = lambda q, d=0.0: np.column_stack([q, curl * np.minimum(q[:, 1], 0) ** 2 + 2.5 * q[:, 0] * q[:, 1] - d])
    with k.on(at=M, far=False, den=1.6, look=dict(mud=.75, dust=.5, wear=1.0)):
        c = k.sheet(o, step=.024, warp=bend, mat="white", toward=(0, 0, 1)); k.back(c, .003); r = np.vstack([o, o[:1]]); k.grid(np.stack([bend(r), bend(r, .003)], 1), mat="plastic_torn"); k.mark(c, "scratch", [bend(np.array([(-.007, -.012)]))[0], bend(np.array([(.006, -l * .8)]))[0]], width=.007); k.bolt((0, 0, .0005), (0, 0, 1), .014, .008, .010)


# ---------------------------------------------------------------- lamp pod
def pod_in(k):
    with k.on(draw="pod_in", den=1.1):
        for i, x in enumerate((-.294, -.098, .098, .294)):
            y = 1.9365 - .095 * x * x
            with k.on(at=shift(x, y, .6625) @ turn((0, 0, 1), (4, 1, -1, -4)[i])):
                b = k.box((-.0145, 0, -.0095), (.0145, .003, .0095), .0008, mat="black", look=dict(wear=1.0)); k.bolt((0, .003, -.001), (0, 1, 0), .012, .006, .0085)
                if i in (0, 3): k.sweep([(0, .002, .0075), (0, .012, .0095), (0, .022, .0145), (0, .026, .0225)], rounded(.024, .003, .001, 1), up=(1, 0, 0), mat="black", look=dict(wear=1.0), far=False)
            g = [(x + .03, 1.925 - .1 * x * x, .618), (x + .035, 1.946, .606), (x + .032, 1.963, .580), (x + .03 + .012 * (i % 2), 1.972, .5585)]; k.tube(g, .0036, 5, mat="tape"); k.ends(g[-1], (.35 * (-1) ** i, .75, -.2), ("wire_red", "wire_black"), .012, .03, 20 + i)
