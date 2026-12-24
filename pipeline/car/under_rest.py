"""Shapes of the set `under`, part 3: tail behind the rear bumper, underside of the bonnet, places where scoop, spoiler, skirts and mirrors sat (see under_build.py)."""
from under_kit import *
from under_nose import SIDES

BACK = frame((0, 0, 0), (1, 0, 0), (0, -1, 0))           # flat things that look to the rear: x = X, y = Z


# ---------------------------------------------------------------- tail
panel_y = lambda x: -1.712 + .0525 * np.clip((np.abs(x) - .50) / .38, 0, 1) ** 2.2          # rear panel: 6 cm in front of the hatch, 9 cm behind the bumper's face


def tail(k):
    with k.on(draw="tail", den=1.0, look=dict(mud=.7, dust=.3, skin=1)):
        out = [(-.872, .305), (-.55, .300), (.285, .300), (.300, .385), (.525, .385), (.540, .300), (.872, .305), (.872, .536), (.80, .537), (.80, .568), (-.80, .568), (-.80, .537), (-.872, .536)]          # the corners end below the wing, which is rounder than the bumper
        def bulge(q):
            # pressed field in the middle that stiffens the sheet
            x, z = q[:, 0], q[:, 1]; a = np.clip((.262 - np.abs(x + .11)) / .02, 0, 1) * np.clip((np.minimum(z - .318, .405 - z)) / .015, 0, 1); return np.column_stack([x, panel_y(x) - .012 * a * a * (3 - 2 * a), z])
        ex = [(x, z) for x in (-.372, -.352, .132, .152) for z in np.linspace(.33, .39, 3)] + [(x, z) for x in np.linspace(-.34, .12, 10) for z in (.318, .333, .390, .405)]; p = k.sheet(out, step=.055, warp=bulge, mat="blue", extra=ex)
        on = lambda x, z: (x, float(panel_y(x)), z)
        for z in (.535,): k.mark(p, "sealer", [on(x, z) for x in np.linspace(-.86, .86, 25)], width=.008)
        for x in np.linspace(-.84, .84, 30): k.mark(p, "spot", on(x, .543), r=.003)
        for s in (-1, 1): k.mark(p, "sealer", [on(s * .600, z) for z in (.31, .40, .53)], width=.010); k.mark(p, "hole", on(s * .70, .36), r=.021, rim=.005); k.mark(p, "hole", on(s * .665, .485), r=.010, rim=.002); k.mark(p, "hole", on(s * .80, .43), r=.008, rim=.002)
        k.mark(p, "hole", on(-.47, .37), r=.012, rim=.003); k.mark(p, "band", [on(x, .523) for x in np.linspace(-.87, .87, 25)], width=.010)
        # closing strip under the edge of the hatch, lower flange
        x = np.linspace(-.80, .80, 17); e = k.grid(np.stack([np.stack([x, panel_y(x) - .0005, np.full(17, .553)], 1), np.stack([x, panel_y(x) - np.interp(np.abs(x), (.66, .80), (.026, .003)), np.full(17, .553)], 1)], 1), mat="blue", far=False, den=.7, toward=(0, 0, -1))
        for a, b in ((-.868, .283), (.542, .868)): x = np.linspace(a, b, 17 if a < 0 else 6); g = k.sweep(np.stack([x, panel_y(x), 0 * x], 1), bent([(.022, .2965), (0, .2965), (0, .302)], [0, .003, 0], 1), fixed=True, closed=False, mat="blue", far=False, toward=(0, -.2, -1))
        rear_beam(k); hangers(k)
        # rear side of the wheel arches: mud thrown up by the wheels, a lip up to the tyre
        for s, M in SIDES:
            with k.on(at=M, mat="splash", look=dict(mud=1.0)): w = k.sheet([(.452, .23), (.880, .23), (.880, .538), (.452, .538)], step=.06, warp=lambda q: np.column_stack([q[:, 0], np.full(len(q), -1.643), q[:, 1]]), den=.8, toward=(0, -1, 0)); k.mark(w, "bead", [(.49, -1.643, .285), (.85, -1.643, .285)], width=.02, h=.004); k.grid(np.stack([np.stack([np.full(6, .880), np.full(6, q), np.linspace(.23, .538, 6)], 1) for q in (-1.643, -1.575)], 1), toward=(1, 0, 0))
        # what closes the body below the panel, with the hollow for the silencer
        with k.on(mat="under", den=.6, look=dict(mud=.9)):
            y0, y1, x0, x1, top = -1.692, -1.602, .288, .537, .386; [k.sheet([(a, 0), (b, 0), (b, .124), (a, .124)], step=.08, warp=lambda q: np.column_stack([q[:, 0], y0 + (y1 - y0) * q[:, 1] / .124, .298 - .084 * q[:, 1] / .124]), toward=(0, -1, -.5)) for a, b in ((-.452, x0),)]
            k.sheet([(x0, -1.708), (x1, -1.708), (x1, -1.43), (x0, -1.43)], step=.08, warp=lambda q: np.column_stack([q, np.full(len(q), top)]), toward=(0, 0, -1)); k.sheet([(x0, .212), (x1, .212), (x1, top), (x0, top)], step=.08, warp=lambda q: np.column_stack([q[:, 0], np.full(len(q), -1.432), q[:, 1]]), toward=(0, -1, 0))
            k.sheet([(x0, -1.602), (x1, -1.602), (x1, -1.43), (x0, -1.43)], step=.09, warp=lambda q: np.column_stack([q, np.full(len(q), .2155)]), toward=(0, 0, 1))
            k.sheet([(-1.705, top), (-1.692, .298), (-1.602, .214), (-1.43, .212), (-1.43, top)], step=.08, warp=lambda q: np.column_stack([np.full(len(q), x0), q]), toward=(1, 0, 0))

def rear_beam(k):
    y = lambda x: -1.752 + .055 * (np.abs(x) / .6) ** 2; x = np.linspace(-.585, .585, 23); out = bent([(.042, -.040), (0, -.040), (0, .040), (.042, .040)], [0, .005, .005, 0], 2); ring = np.vstack([out, [(.042, .0375), (.0025, .0375), (.0025, -.0375), (.042, -.0375)]]); b = k.sweep(np.stack([x, y(x), np.full(23, .462)], 1), ring, fixed=True, up=(0, 0, 1), fi=[*range(0, 21, 4), 22], fj=[0, 2, 5, len(out) - 1, len(out) + 1, len(out) + 2, len(ring)], mat="beam", look=dict(mud=.5, wear=.7)); on = lambda q, z: (q, float(y(q)), z)
    [k.mark(b, "hole", on(q, .462), r=r, rim=.004) for q, r in ((-.5, .011), (-.3, .017), (-.17, .017), (0, .017), (.17, .017), (.3, .017), (.5, .011))]; k.mark(b, "scratch", [on(-.12, .44), on(.03, .447)], width=.006); k.mark(b, "bead", [on(q, .487) for q in np.linspace(-.56, .56, 12)], width=.008, h=.002)
    for s, M in SIDES:
        with k.on(at=M @ frame((.415, float(y(.415)), .462), (1, 0, 0), (0, -1, 0)), mat="galv", look=dict(mud=.5)):
            f = k.box((-.033, -.036, 0), (.033, .036, .003), .001); [k.bolt((a, b_, .003), (0, 0, 1), .015, .007, .010) for a, b_ in ((-.022, .024), (.022, -.024), (.022, .024))]; k.mark(f, "hole", (-.022, -.024, .003), r=.0055, rim=.002)
            for q in (-.018, .018):
                with k.on(at=frame((q - .0015, 0, .003), (0, 0, 1), (1, 0, 0)) @ turn((1, 0, 0), (7 if q > 0 else -3) * s)): k.prism([(0, -.019), (.022, -.013), (.026, 0), (.020, .015), (0, .019)], 0, .003, .0007)
            if s < 0: k.tube([(-.030, 0, .018), (.032, .002, .019)], .0042, 6, smooth=False, mat="bolt", far=False); k.box((-.012, -.013, .009), (.010, .012, .027), .004, mat="plastic", far=False)
        with k.on(at=M): k.box((.385, float(y(.415)) + .040, .428), (.445, -1.69, .496), .004, (0, 0), mat="blue", den=.7)
        # side mounts
        with k.on(at=M @ frame((.812, float(panel_y(.812)), .452), (1, 0, 0), (.42, -1, 0)), mat="galv", look=dict(mud=.6)): k.box((-.022, -.030, 0), (.022, .030, .003), .001); k.sweep([(0, .010, .002), (0, .010, .022), (.004, .012, .034)], rounded(.036, .003, .001, 1), up=(1, 0, 0)); k.bolt((0, -.016, .003), (0, 0, 1), .015, .008, .010)


def hangers(k):
    """Rubber rings of the exhaust, lead of the fog lamp, bracket of the tow eye."""
    for x in (.322, .500):
        k.tube([(x, -1.706, .420), (x, -1.722, .417), (x, -1.734, .407), (x, -1.734, .398), (x, -1.726, .392)], .0042, 6, mat="steel", far=False); a = np.radians(np.arange(0, 361, 30)); k.sweep(np.stack([np.full(13, x), -1.732 + .015 * np.cos(a), .378 + .025 * np.sin(a)], 1), circle(.0055, 6), up=(1, 0, 0), mat="rubber", far=False, crease=100); s = 1 if x < .4 else -1; k.tube([(x, -1.732, .356), (x + s * .022, -1.728, .350), (x + s * .050, -1.722, .346)], .0042, 6, mat="steel", far=False)
    with k.on(at=frame((-.47, float(panel_y(-.47)), .37), (1, 0, 0), (0, -1, 0)), mat="rubber", far=False): k.lathe([(.014, 0), (.014, .004), (.008, .010), (.006, .012), (0, .012)], 12, 0)
    q = [(-.47, -1.718, .37), (-.468, -1.742, .362), (-.455, -1.763, .325), (-.452, -1.771, .285)]; k.tube(q, .0042, 5, mat="tape"); k.ends(q[-1], (.1, -.1, -1), ("wire_red", "wire_black"), .010, .024, 11, True); k.tube([(-.47, -1.718, .372), (-.56, -1.722, .385), (-.67, -1.712, .402), (-.70, -1.700, .372)], .0036, 5, mat="tape", far=False)
    with k.on(mat="steel", look=dict(rust=.6, mud=.7)): b = k.box((-.300, -1.722, .268), (-.256, -1.700, .352), .003); [k.bolt((-.278, -1.722, z), (0, -1, 0), .017, .009, .012) for z in (.286, .332)]


# ---------------------------------------------------------------- underside of the bonnet
def bonnet_in(k, height):
    """height(q) = height of the bonnet's skin over the points q. A pressed frame lies 24 mm below it; between its bands the skin itself is seen."""
    half = np.array([(.640, .815), (.642, 1.033), (.639, 1.271), (.634, 1.508), (.628, 1.745), (.624, 1.815), (.598, 1.868), (.527, 1.886), (.372, 1.900), (.213, 1.908), (0, 1.911)]); rear = np.array([(0, .872), (.286, .859), (.443, .842), (.594, .815)]); edge = np.vstack([rear[::-1] * (-1, 1), rear[1:], half, half[-2::-1] * (-1, 1)])
    skin = lambda q, d: np.column_stack([q, height(q) - d])
    left = [soft(p, .028) for p in ([(.085, .935), (.29, .925), (.085, 1.145)], [(.36, .925), (.560, .905), (.565, 1.19), (.14, 1.19)], [(.115, 1.415), (.565, 1.415), (.555, 1.60)], [(.085, 1.455), (.500, 1.635), (.085, 1.635)], [(.085, 1.70), (.545, 1.70), (.535, 1.795), (.085, 1.815)])]; vent = np.array([(.100, 1.222), (.342, 1.222), (.342, 1.384), (.100, 1.384)]); holes = left + [p * (-1, 1) for p in left]
    with k.on(draw="bonnet_in", den=.62, mat="white", look=dict(mud=.12, dust=.45)):
        f = k.sheet(edge, holes + [vent, vent * (-1, 1)], step=.062, warp=lambda q: skin(q, .0245), toward=(0, 0, -1))
        for i, p in enumerate(holes):
            foil = i == 1          # over the turbo
            r = split(np.vstack([p, p[:1]]), .062); c = p.mean(0); inner = c + (r - c) * (1 - .017 / np.maximum(np.linalg.norm(r - c, axis=1, keepdims=True), .03)); k.grid(np.stack([skin(r, .0245), skin(inner, .0095)], 1), far=False, toward=(0, 0, -1), look=dict(mud=.45, dust=.8))
            s = k.sheet(p, step=.062, warp=lambda q: skin(q, .0094), look=dict(raw=1.0), den=.52, far=False, toward=(0, 0, -1), mat="foil" if foil else "white"); None if foil else [k.mark(s, "glue", [skin(np.array([a]), .0094)[0]], r=.011) for a in inner[:-1][::4]]
        # hem all round: the skin is folded over the frame
        o = split(np.vstack([edge, edge[:1]]), .062); c = np.array([0, 1.36]); d = unit(np.gradient(o, axis=0)); m = np.stack([-d[:, 1], d[:, 0]], 1); m *= np.sign(((c - o) * m).sum(1, keepdims=True)); g = k.grid(np.stack([skin(o, .0095), skin(o, .0262), skin(o + m * .013, .0262), skin(o + m * .0135, .0247)], 1), look=dict(wear=.5), den=.8, fi=[*range(0, len(o) - 1, 3), len(o) - 1], fj=(0, 1, 2), toward=(0, 0, -1))
        # boxes of the two vents, wire of the pins, foil over the turbo
        for s, M in SIDES:
            with k.on(at=M, mat="black"):
                a, b = vent[0], vent[2]; low = lambda q: skin(q, .043); t = k.sheet(vent, step=.07, warp=low, toward=(0, 0, -1)); k.mark(t, "vent", [low(np.array([[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]]))[0]], size=(.20, .12)); r = split(np.vstack([vent, vent[:1]]), .07); k.grid(np.stack([low(r), skin(r, .0243)], 1), far=False)
        for q in [(x, y) for x in (-.603, .603) for y in (.90, 1.10, 1.30, 1.50, 1.68)] + [(x, 1.85) for x in (-.4, -.2, 0, .2, .4)]: k.mark(f, "hole", [skin(np.array([q]), .0245)[0]], r=.011, rim=.003)
        for s in (-1, 1): k.mark(f, "hole", [skin(np.array([(s * .53, 1.757)]), .0245)[0]], r=.014, rim=.003)


# ---------------------------------------------------------------- where smaller parts sat
def patches(k, roof):
    """roof(q) = height of the roof over the points q."""
    top = lambda q, d=.0006: np.column_stack([q, roof(q) + d])
    with k.on(draw="scoop_in", den=1.0, look=dict(mud=.1, dust=.5)):
        o = rounded(.336, .318, .028, 3, (0, -.130)); h = rounded(.196, .118, .014, 2, (0, -.105)); f = k.sheet(o, [h], step=.055, warp=top, mat="patch", toward=(0, 0, 1)); k.mark(f, "sealant", [top(np.array([q]))[0] for q in np.vstack([o, o[:1]])], width=.012)
        for x in (-.1465, .1465): [k.mark(f, "hole", [top(np.array([(x + (y + .13) * .05 * (1 if x < 0 else -1), y)]))[0]], r=.0028, rim=.003) for y in (0, -.085, -.17, -.255)]
        # collar of the duct: the roof is closed there, so the hole is only a dark floor inside of it
        r = np.vstack([h, h[:1]]); m = np.array([0, -.105]); P = np.stack([top(r, .0004), top(r, .0115), top(m + (r - m) * (.972, .955), .0125), top(m + (r - m) * (.95, .92), .0105), top(m + (r - m) * (.945, .91), .0010)], 1); k.grid(P, mat="rubber", crease=60, toward=(0, 0, 1)); k.sheet(m + (h - m) * (.95, .92), step=.07, warp=lambda q: top(q, .0011), mat="void", den=.4, toward=(0, 0, 1))
    with k.on(draw="spoiler_in", den=1.1, look=dict(dust=.6)):
        for x in (-.30, 0, .30):
            o = rounded(.062, .074, .016, 2, (x, -1.277)); f = k.sheet(o, step=.04, warp=top, mat="patch", toward=(0, 0, 1)); foot = rounded(.036, .048, .006, 2, (x, -1.276)); k.mark(f, "sealant", [top(np.array([q]))[0] for q in np.vstack([foot, foot[:1]])], width=.004)
            for i, a in enumerate((-.011, .011)):
                p = top(np.array([(x + a, -1.276)]))[0]
                if (x > .1) == (i == 1) and x: k.tube([p, p + (.002, -.003, .011)], .0030, 6, smooth=False, mat="bolt", caps=(0, 1), far=False)
                else: k.mark(f, "hole", [p], r=.0042, rim=.003)
    for s, M in SIDES:
        n = "r" if s > 0 else "l"
        with k.on(at=M, draw=f"skirt_in_{n}", den=.8, look=dict(mud=.95, dust=.4, skin=1)):
            y = np.linspace(-.826, .822, 31); path = np.stack([np.full(31, .772), y, 0 * y], 1); prof = bent([(-.046, .2235), (-.004, .2235), (-.004, .262), (-.0085, .290)], [0, .006, .010, 0], 2); g = k.sweep(path, prof, closed=False, fixed=True, up=(0, 0, 1), mat="sill", look=dict(mud=.15, dust=.1), fi=range(0, 31, 5), toward=(1, 0, -.6)); k.mark(g, "band", [(.768, a, .283) for a in y], width=.007)
            for i, a in enumerate(np.linspace(-.76, .76, 9)):
                if i in (2, 7): k.mark(g, "hole", (.768, a, .247), r=.0045, rim=.002); continue
                with k.on(mat="plastic_grey" if i % 3 else "plastic", far=False): k.box((.767, a - .010, .238), (.7745, a + .010, .256), .0018); None if i in (4,) else k.box((.7735, a - .006, .243), (.7795, a + .005, .2515), .0015)
        with k.on(at=M, draw=f"mirror_in_{n}", den=1.3, look=dict(dust=.4, mud=.1)): mirror_stub(k, s)


def mirror_stub(k, s):
    """Rest of the mirror's foot on the triangle that stays on the door."""
    with k.on(at=frame((.7585, .520, .957), (0, -1, 0), (1, .06, .22))):
        b = k.prism(rounded(.064, .040, .012, 2), -.004, .010, .003, (0, 1), mat="plastic"); rim = rounded(.050, .027, .009, 2); r = np.vstack([rim, rim[:1]]); g = np.random.default_rng(3 + s); h = .016 + .009 * g.random(len(rim)); h = np.append(h, h[0]); k.grid(np.stack([np.column_stack([r, np.full(len(r), .0095)]), np.column_stack([r * .97, h])], 1), mat="plastic", far=False); k.grid(np.stack([np.column_stack([r * .84, np.full(len(r), .0095)]), np.column_stack([r * .86, h])], 1), mat="plastic", far=False, flip=True); k.grid(np.stack([np.column_stack([r * .97, h]), np.column_stack([r * .86, h])], 1), mat="plastic_torn", far=False)
        k.mark(k.charts[-4], "hole", (.004, 0, .010), r=.008, rim=.001); k.tube([(-.017, .004, .009), (-.017, .004, .021)], .0042, 6, smooth=False, mat="steel", caps=(0, 1), far=False)
        k.wire([(.004, .002, .008), (.006, .004, .030), (.010, -.004, .046), (.018, -.016, .052)], .0024, "wire_red", far=True); k.wire([(.006, -.002, .008), (.012, -.004, .026), (.022, -.004, .034), (.034, -.012, .033)], .0024, "wire_black", far=True); [k.tube([p, np.asarray(p) + d], .0014, 4, smooth=False, mat="copper", far=False) for p, d in (((.018, -.016, .052), (.003, -.006, .001)), ((.034, -.012, .033), (.006, -.003, -.002)))]
