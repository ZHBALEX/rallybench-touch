"""Shapes of the set `under`, part 2: engine bay (see under_build.py). The engine is built upright in its own place ENGINE and leans to the right as a whole."""
from under_kit import *
from under_nose import SIDES

LEAN = 22; ENGINE = shift(-.05, 0, .34) @ turn((0, 1, 0), LEAN)
CYL = [1.215 + .088 * i for i in range(5)]
ARCH = np.array([(.800, .600), (.838, .600), (.862, .624), (.90, .662), (.94, .698), (.98, .724), (1.02, .743), (1.06, .757), (1.10, .764), (1.16, .770), (1.23, .771), (1.30, .769), (1.36, .762), (1.42, .746), (1.47, .726), (1.51, .702), (1.55, .668), (1.585, .628), (1.615, .575), (1.634, .510), (1.646, .42), (1.648, .225)])          # wheel arch as seen from the bay: half a centimetre above the liner
WING = np.array([(.80, .837), (.823, .834), (.982, .816), (1.141, .795), (1.299, .773), (1.457, .749), (1.615, .724), (1.774, .700), (1.80, .696)])         # lower edge of the wing's inner border
FRONT = frame((0, 0, 0), (-1, 0, 0), (0, 1, 0))          # flat things that look forward: x = -X, y = Z
ALONG = frame((0, 0, 0), (1, 0, 0), (0, 1, 0))           # turned or drawn along Y: x = X, y = -Z


def bay(k):
    with k.on(draw="bay", den=1.0):
        [wheel_house(k, s, M) for s, M in SIDES]; floor(k); bulkhead(k)
        with k.on(at=ENGINE): engine(k)
        intake(k); exhaust(k); front_of_engine(k); vessels(k); brakes(k); looms(k); brace(k)


def wheel_house(k, s, M):
    """Inner wing: arch, wall with the chassis leg, strut tower, rail that carries the wing."""
    paint = dict(mud=.35, dust=.6, skin=1)
    with k.on(at=M, mat="white", look=paint):
        a = split(ARCH[:19], .07); n = len(a); d = unit(np.gradient(a, axis=0)); nrm = np.stack([-d[:, 1], d[:, 0]], 1); col = [(.448, -.011), (.4525, -.002), (.459, 0), (.51, 0), (.57, 0), (.632, 0)]
        P = np.array([[(x, *(a[i] + nrm[i] * o)) for x, o in col] for i in range(n)]); h = k.grid(P, fi=range(0, n, 2) if n % 2 else [*range(0, n - 1, 2), n - 1], fj=(0, 2, 5), toward=(-.3, 0, 1))
        for y in (.95, 1.05, 1.36, 1.46): z = float(np.interp(y, ARCH[:, 0], ARCH[:, 1])); k.mark(h, "bead", [(.485, y, z), (.632, y, z)], width=.016, h=.003)
        k.mark(h, "sealer", [(.625, *p) for p in a], width=.011); k.mark(h, "sealer", [(.462, *p) for p in a], width=.007)
        # wall towards the engine, bay side of the longeron
        top = [(-y, z) for y, z in (a + nrm * -.011)]; poly = [(-1.642, .225), (-.803, .225), *top, (-1.642, .43)]
        w = k.sheet(poly, step=.062, warp=lambda q: np.column_stack([np.full(len(q), .448), -q[:, 0], q[:, 1]]), den=.85, toward=(-1, 0, 0))
        for y0, y1, z in ((.86, 1.10, .60), (.90, 1.10, .655), (1.33, 1.55, .60), (1.32, 1.50, .655)): k.mark(w, "bead", [(.448, y0, z), (.448, y1, z)], width=.016, h=.003)
        k.mark(w, "sealer", [(.448, .806, .30), (.448, .806, .66)], width=.010); k.mark(w, "hole", (.448, 1.44, .56), r=.012, rim=.003); [k.mark(w, "spot", (.448, y, .537), r=.003) for y in np.arange(.84, 1.62, .045)]
        # front of the arch: what stones and mud hit
        f = k.sheet([(.452, .225), (.884, .225), (.884, .545), (.862, .60), (.82, .622), (.452, .622)], step=.06, warp=lambda q: np.column_stack([q[:, 0], front_y(q[:, 1]), q[:, 1]]), look=dict(mud=1.0, dust=.3), mat="splash", den=1.05, toward=(0, 1, 0))
        rim = np.array([(.884, .226), (.884, .36), (.884, .50), (.884, .545), (.862, .60), (.82, .622)]); k.grid(np.stack([np.column_stack([rim[:, 0], front_y(rim[:, 1]) - e, rim[:, 1]]) for e in (0, .012)], 1), mat="splash", toward=(1, 0, .2), look=dict(mud=1.0))
        for z in (.285, .345, .45): k.mark(f, "bead", [(.49, 1.647, z), (.855, 1.647, z)], width=.022, h=.005)
        k.mark(f, "sealer", [(.462, 1.647, .23), (.462, 1.647, .54)], width=.010)
        k.box((.386, .803, .447), (.4485, 1.602, .523), .008, (0, 0), look=dict(oil=.35)); k.box((.355, .803, .20), (.4485, 1.70, .262), .010, (0, 0), mat="black", den=.6, look=dict(mud=.8))
        # strut tower
        with k.on(at=frame((.566, 1.212, .7665), (1, 0, 0), (-.115, 0, 1))):
            k.lathe([(.083, -.006), (.080, .004), (.069, .0065), (.060, .0065)], 22, 10); k.lathe([(.062, .0055), (.062, .0105), (.026, .0105), (.026, .0125), (0, .0125)], 20, 8, mat="zinc", look=dict(mud=.2)); [k.bolt((.046 * math.cos(q), .046 * math.sin(q), .0105), (0, 0, 1), .0165, .0085, .011) for q in np.radians((35, 155, 275))]; k.bolt((0, 0, .0125), (0, 0, 1), .024, .006, mat="steel")
        # rail of the wing with its bolts and the rubber on it
        q = split(WING, .06); path = np.column_stack([np.full(len(q), .6515), q[:, 0], q[:, 1] - .0125]); r = k.sweep(path, bent([(.022, -.024), (.022, 0), (0, 0)], [0, .004, 0], 2), closed=False, fixed=True, up=(0, 0, 1), fi=range(0, len(q), 2) if len(q) % 2 else [*range(0, len(q) - 1, 2), len(q) - 1], toward=(0, 0, 1))
        k.sweep(path - (.0, 0, .0015), bent([(.0205, -.024), (.0205, 0), (0, 0)], [0, .003, 0], 1), closed=False, fixed=True, up=(0, 0, 1), far=False, den=.5, toward=(0, 0, -1))
        for y in (.90, 1.08, 1.40, 1.56, 1.72): z = float(np.interp(y, WING[:, 0], WING[:, 1])) - .0125; k.bolt((.6405, y, z), (0, .13, 1), .0135, .006, .0085)


def front_y(z): return np.interp(z, ARCH[11:, 1][::-1], ARCH[11:, 0][::-1]) + .0005


def floor(k):
    """Tray under the engine: hardly any light gets there, but it must not be open to the road."""
    with k.on(mat="floor", den=.42, look=dict(mud=1.0, oil=.5)): k.sheet([(-.45, .80), (.45, .80), (.45, 1.60), (.37, 1.905), (-.37, 1.905), (-.45, 1.60)], step=.075, warp=lambda q: np.column_stack([q, np.interp(q[:, 1], [.8, 1.56, 1.905], [.236, .236, .262])]))


def bulkhead(k):
    edge = lambda x: np.interp(np.abs(x), [0, .44, .594, .66], [.852, .838, .812, .803])
    with k.on(mat="white", look=dict(mud=.15, dust=.65)):
        with k.on(at=FRONT):
            low = k.sheet([(-.447, .23), (.447, .23), (.447, .664), (-.447, .664)], step=.07, warp=lambda q: np.column_stack([q, np.full(len(q), .806)]), den=.7)
            up = k.sheet([(-.650, .655), (.650, .655), (.650, .829), (-.650, .829)], step=.06, warp=lambda q: np.column_stack([q, edge(q[:, 0])]), den=.95)
        x = np.linspace(-.65, .65, 21); k.grid(np.stack([np.stack([x, edge(x), np.full(21, .6555)], 1), np.stack([x, np.full(21, .800), np.full(21, .6555)], 1)], 1), far=False, den=.5, toward=(0, 0, -1))
        for q in (-.15, .10): k.mark(up, "bead", [(q, .85, .69), (q, .85, .80)], width=.02, h=.004)
        k.mark(up, "sealer", [(-.64, .8, .662), (-.44, .84, .662), (0, .852, .662), (.44, .84, .662), (.64, .8, .662)], width=.009)
        for q in np.linspace(-.42, .42, 12): k.mark(up, "spot", (q, .85, .818), r=.003)
        p = k.mark(up, "label", (.20, .85, .755), size=(.085, .045), text="VARG|TYP 84 R5T|Nr. 0017", ink=(.03, .03, .03), paper=(.50, .50, .48), metal=1)
        k.mark(up, "label", (.07, .85, .765), size=(.055, .03), text="1-2-4-5-3", ink=(.02, .02, .02), paper=(.70, .66, .55))
        with k.on(mat="alu"):
            with k.on(at=frame((.245, .848, .705), (1, 0, 0), (0, 1, 0))): d = k.box((-.05, -.021, 0), (.05, .021, .0025), .0007, far=False); [k.bolt((a, b, .0025), (0, 0, 1), .009, .003, mat="steel") for a in (-.042, .042) for b in (-.014, .014)]
        for a, b, r in ((-.115, .705, .017), (.02, .70, .021), (.33, .70, .017)):
            with k.on(at=frame((a, float(edge(a)), b), (1, 0, 0), (0, 1, 0)), mat="rubber", far=False): k.lathe([(r, 0), (r, .005), (r * .7, .012), (r * .4, .014), (0, .014)], 12, 0)
    # rubber along the edge of the cowl
    q = [(x, float(np.interp(abs(x), [0, .44, .594], [.883, .852, .826])) - .004, float(np.interp(abs(x), [0, .44, .60], [.836, .831, .829])) - .004) for x in np.linspace(-.59, .59, 15)]; k.tube(q, .0062, 6, mat="rubber", look=dict(dust=.6))


# ---------------------------------------------------------------- engine (upright, u right, y forward, w up, crank at 0)
def engine(k):
    with k.on(look=dict(oil=.6, dust=.45, mud=.1)):
        b = k.box((-.106, 1.13, -.09), (.106, 1.655, .206), .008, (0, 0), mat="iron", den=.8); [k.mark(b, "bead", [(-.106, y, -.02), (-.106, y, .17)], width=.018, h=.006) for y in np.linspace(1.17, 1.62, 6)]; [k.mark(b, "plug", (-.106, y, .10), r=.019) for y in CYL]
        h = k.box((-.119, 1.140, .206), (.119, 1.650, .300), .006, mat="cast"); [k.mark(h, "bead", [(-.119, y + .044, .215), (-.119, y + .044, .29)], width=.012, h=.004) for y in CYL]
        k.box((-.1205, 1.138, .204), (.1205, 1.652, .2085), .0006, (0, 0), mat="steel", far=False, look=dict(rust=.4))
        cam_cover(k)
        # toothed belt case
        out = [(-.118, -.05), (.118, -.05), (.128, .10), (.120, .28), (.098, .352), (.060, .372), (-.060, .372), (-.098, .352), (-.120, .28), (-.128, .10)]
        with k.on(at=ALONG, mat="plastic"): t = k.prism([(a, -c) for a, c in out], 1.657, 1.697, .007, (0, 1)); [k.mark(t, "bead", [(a, 1.697, .20), (a * .8, 1.697, .33)], width=.010, h=.003) for a in (-.08, -.04, .04, .08)]; k.mark(t, "bead", [(-.10, 1.697, .17), (.10, 1.697, .17)], width=.012, h=.003); k.mark(t, "label", (.0, 1.697, .27), size=(.06, .03), text="ZAHNRIEMEN", ink=(.02, .02, .02), paper=(.72, .58, .05))
        [k.bolt((a, 1.697, c), (0, 1, 0), .013, .006, .009) for a, c in ((-.098, .30), (.098, .30), (-.112, .12), (.112, .12), (0, .357))]
        # clutch bell, starter
        with k.on(at=ALONG, mat="cast", den=.65): k.lathe([(.13, .955), (.150, .965), (.176, 1.085), (.188, 1.100), (.188, 1.126), (.10, 1.130)], 20, 8); [k.box((.182 * math.cos(q) - .010, .182 * math.sin(q) - .010, 1.09), (.182 * math.cos(q) + .010, .182 * math.sin(q) + .010, 1.13), .004, far=False) for q in np.radians(range(200, 341, 28))]
        with k.on(at=ALONG @ shift(-.165, -.05, 0), mat="black"): k.lathe([(0, .935), (.034, .935), (.038, .945), (.038, 1.085), (.03, 1.09)], 14, 6, den=.6)


def cam_cover(k):
    sec = [(-.090, .300), (.090, .300), (.090, .340), (.063, .374), (-.063, .374), (-.090, .340)]
    with k.on(mat="red_wrinkle", look=dict(oil=.25, dust=.5), den=1.25):
        with k.on(at=ALONG): c = k.prism([(a, -b) for a, b in sec], 1.143, 1.644, .006)
        body = k.charts[-3:]
        for q in (-.048, -.032, .032, .048): k.mark(body, "rib", [(q, 1.165, .374), (q, 1.622, .374)], width=.006, h=.0035)
        k.mark(body, "relief", (0, 1.37, .374), size=(.052, .25), text="VARG  R5 TURBO", h=.002, turn=90)
        fl = k.box((-.099, 1.139, .3002), (.099, 1.648, .3075), .001, (0, 1), den=.8)
        for y in np.linspace(1.165, 1.622, 6): [k.bolt((a, y, .3075), (0, 0, 1), .0125, .008, .0085) for a in (-.0935, .0935)]
    with k.on(at=shift(.012, 1.588, .372), mat="black", look=dict(oil=.8)): c = k.lathe([(.030, 0), (.030, .005), (.0265, .005), (.0265, .018), (.023, .021), (0, .021)], 16, 6); k.box((-.022, -.004, .021), (.022, .004, .0265), .0015, far=False)
    k.mark(body, "stain", (.012, 1.555, .374), r=.05)
    # ignition: distributor behind the head, five leads over the shoulder of the cover
    with k.on(at=ALONG @ shift(.02, -.27, 0)): k.lathe([(0, 1.045), (.026, 1.045), (.037, 1.056), (.039, 1.082), (.041, 1.098)], 16, 8, mat="cap_red"); k.lathe([(.034, 1.098), (.034, 1.14)], 14, 6, mat="cast")
    for i, y in enumerate(CYL):
        a = math.radians(60 + 72 * i); p0 = np.array([.02 + .024 * math.cos(a), 1.047, .27 + .024 * math.sin(a)]); u = -.071 - .0088 * (4 - i) * .9; w = .3775 - .0085 * (4 - i) * 1.0
        k.tube([p0, p0 + (0, -.022, .003)], .0072, 7, smooth=False, mat="rubber", far=False); line = [p0 + (0, -.018, .002), p0 + (-.012, -.040, .035), (-.045 - .006 * (4 - i), 1.062, .37 - .004 * (4 - i)), (u, 1.13, w), (u, 1.20, w), (u, max(y - .035, 1.205), w), (-.100, y - .006, .345), (-.108, y, .322)]; k.tube(line if i else line[:5] + line[6:], .0042, 6, mat="lead", step=.055, bend=24, far=i in (1, 4)); k.tube([(-.1075, y, .325), (-.109, y, .297)], .0078, 8, smooth=False, mat="rubber", far=False)
    [k.box((-.106, y - .0035, .336), (-.064, y + .0035, .3445), .0012, mat="plastic", far=False) for y in (1.17, 1.34, 1.52)]
    # breather
    k.tube([(.05, 1.60, .368), (.05, 1.60, .392)], .011, 8, smooth=False, mat="alu", far=False); k.tube([(.05, 1.60, .386), (.052, 1.603, .402), (.10, 1.615, .398), (.19, 1.63, .33), (.25, 1.64, .29)], .0125, 8, mat="hose")


def intake(k):
    """Left side: plenum with five pipes, injection lines, throttle and the hose from the intercooler."""
    with k.on(look=dict(dust=.55, oil=.25, mud=.12)):
        cx, cz = -.232, .658
        with k.on(mat="cast"):
            path = [(cx, y, cz) for y in np.linspace(1.165, 1.60, 9)]; p = k.sweep(path, rounded(.094, .082, .026, 2), fixed=True, caps=(1, 1), fi=(0, 4, 8), fj=(0, 3, 6, 9, 12)); k.mark(p, "relief", (cx, 1.40, cz + .041), size=(.036, .20), text="VARG", h=.0025, turn=-90); [k.mark(p, "rib", [(cx - .035, y, cz + .041), (cx + .035, y, cz + .041)], width=.006, h=.003) for y in (1.20, 1.235, 1.27, 1.525, 1.56)]
            for i, y in enumerate(CYL): k.tube([(cx + .040, y + .010, cz + .006), (cx + .085, y + .006, cz + .016), (cx + .125, y, cz + .004), (cx + .168, y, cz - .028)], .0205, 10, step=.05, bend=22)
            for i, y in enumerate(CYL):
                with k.on(at=frame((-.069, y, .635), (0, 1, 0), (-.84, 0, .54))): k.prism(rounded(.074, .052, .012, 1), -.012, -.002, .002, (0, 1), far=False); [k.bolt((a, 0, -.002), (0, 0, 1), .0125, .008, .0085) for a in (-.030, .030)]
        # injectors with braided lines to the fuel distributor
        fd = np.array([-.366, 1.492, .646])
        for i, y in enumerate(CYL):
            t = np.array([-.098, y - .012, .684]); k.tube([t + (-.006, 0, -.022), t + (0, 0, .004)], .0072, 6, smooth=False, mat="brass", far=False); a = math.radians(-60 + 60 * i); o = fd + (.026 * math.cos(a), .026 * math.sin(a), .008); k.bolt(o + (0, 0, .001), (0, 0, 1), .0125, .008, .0, mat="brass"); k.tube([o + (0, 0, .004), o + (.012 * math.cos(a), .010 * math.sin(a), .026 + .003 * i), (cx - .055, (y + 1.492) / 2 + .01 * i - .02, .728 - .002 * i), (cx + .06, y - .02, .722), t + (0, 0, .004)], .0042, 6, mat="braid", step=.055, bend=24, far=i in (0, 3))
        with k.on(at=shift(*fd)): k.lathe([(.043, -.050), (.043, -.002), (.039, .003), (0, .003)], 18, 8, mat="iron", look=dict(oil=.5)); k.lathe([(.052, -.056), (.052, -.046), (.043, -.046)], 18, 8, mat="alu")
        m = k.box((-.436, 1.395, .505), (-.292, 1.585, .592), .008, (0, 1), mat="cast"); [k.mark(m, "bead", [(-.42, y, .592), (-.305, y, .592)], width=.008, h=.003) for y in (1.41, 1.42, 1.57)]; [k.bolt((a, y, .592), (0, 0, 1), .0125, .007, .009) for a in (-.425, -.303) for y in (1.405, 1.575)]
        # throttle body and elbow
        k.sweep([(cx, y, cz) for y in (1.60, 1.612)], rounded(.088, .078, .012, 1), fixed=True, caps=(0, 1), mat="alu", far=False); k.tube([(cx, 1.61, cz), (cx, 1.648, cz)], .030, 14, smooth=False, mat="cast")
        with k.on(at=frame((cx - .036, 1.628, cz), (0, 0, 1), (-1, 0, 0)), far=False): k.lathe([(.017, 0), (.017, .004), (.013, .004), (.013, .008), (.017, .008), (.017, .012), (0, .012)], 12, 0, mat="zinc")
        q = [(cx, 1.638, cz), (cx - .002, 1.668, cz - .004), (cx - .022, 1.704, .628), (cx - .060, 1.728, .565), (cx - .092, 1.744, .485), (cx - .110, 1.758, .415), (cx - .135, 1.765, .362)]; k.tube(q, .0345, 14, mat="hose_blue", step=.045, bend=15); k.clamp((cx, 1.643, cz), (0, 1, 0), .0345, .012, (0.5, 0, 1)); k.clamp((cx - .106, 1.755, .432), (-.18, .13, -1), .0345, .012, (0, 1, 0))


def exhaust(k):
    """Right side: cast manifold, turbo, heat shield, wrapped pipe down."""
    with k.on(look=dict(dust=.35, mud=.1)):
        with k.on(mat="exhaust"):
            for i, y in enumerate(CYL): k.tube([(.150, y, .533), (.186, y, .531), (.222, y + (1.39 - y) * .12, .512), (.246, y + (1.39 - y) * .22, .492)], .0205, 10, step=.05, bend=20)
            k.tube([(.248, 1.205, .487), (.249, 1.30, .486), (.250, 1.39, .488), (.249, 1.48, .486), (.248, 1.575, .487)], [.022, .029, .033, .029, .022], 10, caps=(1, 1))
            for y in CYL:
                with k.on(at=frame((.1535, y, .5275), (0, 1, 0), (.927, 0, -.375))): k.prism(rounded(.076, .056, .010, 1), 0, .010, .002, (0, 1), far=False); [k.bolt((a, 0, .010), (0, 0, 1), .0135, .009, mat="rusty") for a in (-.031, .031)]
            k.tube([(.250, 1.372, .490), (.266, 1.352, .512), (.282, 1.342, .540)], .0265, 10, step=.04)
        # turbo: two snails on one shaft
        c = np.array([.300, 0, .558])
        with k.on(at=ALONG @ shift(c[0], -c[2], 0)):
            snail(k, 1.338, .046, .013, .031, 200, -1, "exhaust"); k.lathe([(.022, 1.285), (.040, 1.287), (.044, 1.302), (.058, 1.312), (.074, 1.336), (.058, 1.362), (.044, 1.368), (.030, 1.372)], 18, 8, mat="exhaust")
            k.lathe([(.030, 1.370), (.030, 1.385), (.024, 1.390), (.024, 1.412), (.032, 1.418), (.060, 1.420)], 14, 6, mat="iron"); snail(k, 1.452, .050, .012, .025, 60, 1, "cast"); k.lathe([(.062, 1.420), (.076, 1.424), (.076, 1.434), (.070, 1.452), (.056, 1.470), (.040, 1.476), (.036, 1.500), (.0345, 1.512)], 20, 8, mat="cast"); [k.box((.071 * math.cos(q) - .006, .071 * math.sin(q) - .006, 1.417), (.071 * math.cos(q) + .006, .071 * math.sin(q) + .006, 1.438), .0015, mat="bolt", far=False) for q in np.radians(range(20, 380, 60))]
        k.tube([(.300, 1.500, .558), (.300, 1.530, .558), (.303, 1.575, .568), (.306, 1.632, .578)], .038, 14, mat="hose", step=.03); k.clamp((.300, 1.507, .558), (0, 1, 0), .038, .012, (.3, 0, 1)); k.clamp((.3055, 1.618, .5765), (0, 1, .16), .038, .012, (.3, 0, 1))
        # oil lines and wastegate
        k.tube([(.300, 1.401, .580), (.300, 1.401, .612), (.27, 1.41, .640), (.19, 1.43, .655), (.13, 1.46, .640)], .0052, 6, mat="braid"); k.bolt((.300, 1.401, .584), (0, 0, 1), .016, .012, mat="brass")
        with k.on(at=frame((.372, 1.432, .640), (0, 1, 0), (.15, .1, 1))): k.lathe([(.014, -.018), (.032, -.014), (.036, -.004), (.036, .003), (.031, .012), (.010, .016), (.008, .024), (0, .024)], 16, 8, mat="zinc")
        k.tube([(.376, 1.434, .664), (.378, 1.436, .682), (.372, 1.46, .690), (.345, 1.49, .660), (.33, 1.475, .625)], .0045, 6, mat="hose_red")
        # pressure pipe forward to the intercooler, wrapped pipe down to the road
        k.tube([(.243, 1.452, .512), (.236, 1.475, .492), (.24, 1.53, .465), (.275, 1.60, .435), (.33, 1.66, .41)], .0265, 10, mat="alu", step=.05)
        k.tube([(.300, 1.292, .558), (.300, 1.262, .556), (.298, 1.215, .530), (.285, 1.165, .470), (.25, 1.115, .40), (.215, 1.03, .315), (.19, .97, .265)], .036, 12, mat="wrap", step=.05); k.clamp((.298, 1.222, .534), (-.03, -.88, -.45), .037, .008, mat="steel"); k.clamp((.262, 1.128, .418), (-.3, -.55, -.72), .037, .008, mat="steel")
        # heat shield: dimpled aluminium, bent down at its edges
        u = np.array([.176, .184, .212, .262, .312, .360, .390, .403, .406]); z = np.array([.588, .614, .642, .659, .666, .663, .643, .612, .574]); y = np.linspace(1.165, 1.392, 6); d = np.array([-.014, 0, 0, 0, 0, -.012]); P = np.stack([np.column_stack([u, np.full(9, a), z + b]) for a, b in zip(y, d)], 0); g = k.grid(P, mat="shield", fi=(0, 2, 5), fj=(0, 2, 4, 6, 8), look=dict(heat=.8), toward=(0, 0, 1)); k.back(g, .0012); [k.bolt((a, b, float(np.interp(a, u, z)) + .0005), (0, 0, 1), .0125, .006, .011) for a, b in ((.23, 1.19), (.23, 1.365), (.355, 1.19))]


def snail(k, y, R, r0, r1, start, way, mat):
    """Spiral housing round the z axis of the place, in the plane z = y: the pipe grows to its outlet, which leaves it straight."""
    a = np.radians(start + way * np.linspace(0, 330, 15)); r = np.linspace(r0, r1, 15); c = np.column_stack([(R + r * .85) * np.cos(a), (R + r * .85) * np.sin(a), np.full(15, y)]); d = unit(np.array([-math.sin(a[-1]), math.cos(a[-1]), 0]) * way); p = np.vstack([c, c[-1] + d * .03, c[-1] + d * .055]); k.sweep(p, circle(1.0, 10, .3), up=(0, 0, 1), scale=np.concatenate([r, [r1, r1 * 1.06]]), caps=(1, 1), mat=mat, crease=80, fi=(0, 3, 6, 9, 12, 14, 16), fj=(0, 2, 5, 8, 10))


def front_of_engine(k):
    """Pulleys, belts, alternator, water hoses, fan, air box."""
    P = lambda u, w: (ENGINE @ np.array([u, 0, w, 1]))[[0, 2]]; crank, pump = P(0, 0), P(-.075, .135); alt = np.array([-.207, .538])
    with k.on(look=dict(dust=.4, oil=.3, mud=.25)):
        for (x, z), r, m in ((crank, .072, "steel"), (pump, .050, "steel"), (alt, .034, "steel")):
            with k.on(at=ALONG @ shift(x, -z, 0), mat=m): c = k.lathe([(r * .3, 1.700), (r * .93, 1.703), (r, 1.706), (r * .88, 1.7125), (r, 1.719), (r * .93, 1.722), (r * .45, 1.720), (r * .4, 1.728), (0, 1.728)], 20, 8, den=.8)
        belt(k, [(crank, .0665), (alt, .0305), (pump, .0455)][::1], 1.7125, .011)
        with k.on(at=ALONG @ shift(alt[0], -alt[1], 0), mat="cast"):
            k.lathe([(0, 1.578), (.040, 1.580), (.056, 1.592), (.060, 1.602), (.060, 1.626), (.0585, 1.628), (.0585, 1.648), (.060, 1.650), (.060, 1.676), (.050, 1.690), (.018, 1.694), (.018, 1.702)], 20, 8); [k.box((.047 * math.cos(q) - .004, .047 * math.sin(q) - .004, 1.672), (.047 * math.cos(q) + .004, .047 * math.sin(q) + .004, 1.692), .001, mat="black", far=False) for q in np.radians(range(0, 360, 30))]
        k.box((-.262, 1.60, .590), (-.150, 1.612, .612), .002, mat="zinc", far=False)
        # thermostat housing and the hose to the radiator
        k.tube([(-.035, 1.650, .628), (-.040, 1.700, .640)], .023, 10, smooth=False, mat="cast"); q = [(-.039, 1.688, .637), (-.046, 1.722, .646), (-.09, 1.757, .655), (-.20, 1.774, .652), (-.32, 1.781, .628), (-.385, 1.788, .598), (-.4055, 1.805, .586)]; k.tube(q, .0215, 12, mat="hose", step=.05, bend=16); k.clamp((-.041, 1.700, .640), (-.15, .95, .25), .0215, .010); k.clamp((-.4045, 1.803, .587), (-.55, .8, -.3), .0215, .010, (0, 0, 1))
        # fan in its frame behind the radiator
        f = k.sheet([(-.33, .384), (.33, .384), (.33, .616), (-.33, .616)], step=.08, warp=lambda q: np.column_stack([-q[:, 0], np.full(len(q), 1.806), q[:, 1]]), mat="plastic", den=.6, toward=(0, -1, 0)); k.mark(f, "fan", (0, 1.806, .50), r=.108); k.grid(np.stack([np.stack([np.linspace(-.33, .33, 12), np.full(12, y), np.full(12, .616)], 1) for y in (1.806, 1.826)], 1), mat="plastic", fi=(0, 5, 11), den=.6, toward=(0, 0, 1))
        with k.on(at=ALONG @ shift(0, -.50, 0), mat="black"): k.lathe([(0, 1.752), (.040, 1.754), (.046, 1.762), (.046, 1.800)], 14, 6)
        # air box with clips
        with k.on(mat="plastic", look=dict(dust=.7)):
            k.box((.236, 1.634, .500), (.440, 1.772, .604), .008, (0, 0)); lid = k.box((.231, 1.629, .604), (.445, 1.777, .655), .009, (0, 1)); [k.mark(lid, "bead", [(q, 1.65, .655), (q, 1.755, .655)], width=.010, h=.003) for q in np.linspace(.262, .414, 6)]; k.mark(lid, "label", (.338, 1.70, .655), size=(.07, .035), text="LUFTFILTER|ALLE 500 KM", ink=(.75, .75, .72), paper=(.03, .03, .03))
            [k.box((a, b, .585), (a + c, b + d, .628), .001, mat="steel", far=False) for a, b, c, d in ((.27, 1.777, .012, .003), (.39, 1.777, .012, .003), (.228, 1.70, .003, .012), (.29, 1.626, .012, .003), (.40, 1.626, .012, .003))]
            k.tube([(.44, 1.72, .56), (.485, 1.722, .565), (.53, 1.735, .575), (.555, 1.752, .59)], .031, 12, mat="corrugated", step=.04)


def belt(k, wheels, y, w):
    """Belt round three pulleys (centre, radius), counterclockwise as seen from the front (x to the left there)."""
    pts = []; c = [np.asarray(q) for q, _ in wheels]; r = [q for _, q in wheels]; m = np.mean(c, 0); order = sorted(range(len(c)), key=lambda i: math.atan2(*(c[i] - m)[::-1])); c, r = [c[i] for i in order], [r[i] for i in order]; n = len(c); tang = []
    for i in range(n):
        j = (i + 1) % n; d = c[j] - c[i]; l = np.linalg.norm(d); a = math.atan2(d[1], d[0]); b = math.acos((r[i] - r[j]) / l); q = a - b; e = np.array([math.cos(q), math.sin(q)]); tang.append(q)
    for i in range(n):
        a0, a1 = tang[i - 1], tang[i]
        while a1 < a0: a1 += 2 * math.pi
        for t in np.linspace(a0, a1, max(2, int((a1 - a0) / .45) + 1)): pts.append(c[i] + r[i] * np.array([math.cos(t), math.sin(t)]))
    p = split(np.array(pts + pts[:1]), .06); out = p + unit(np.vstack([p[1] - p[-2], p[2:] - p[:-2], p[1] - p[-2]]))[:, ::-1] * (1, -1) * .0045
    ring = lambda a, s: np.column_stack([a[:, 0], np.full(len(a), y + s * w / 2), a[:, 1]])
    k.grid(np.stack([ring(out, 1), ring(out, -1)], 1), mat="belt", far=False); k.grid(np.stack([ring(p, -1), ring(p, 1)], 1), mat="belt", far=False); [k.grid(np.stack([ring(p, s), ring(out, s)], 1), mat="belt", far=False, toward=(0, s, 0)) for s in (-1, 1)]


def vessels(k):
    """Right side by the bulkhead: oil tank in straps, expansion tank for the water."""
    with k.on(look=dict(dust=.6, mud=.08)):
        with k.on(at=shift(.372, .905, 0)):
            k.lathe([(.05, .425), (.066, .435), (.066, .672), (.060, .690), (.030, .697), (.030, .706)], 20, 8, mat="alu", look=dict(oil=.4)); k.lathe([(.034, .706), (.034, .720), (.028, .724), (0, .724)], 14, 6, mat="black"); [k.lathe([(.0665, z), (.0685, z), (.0685, z + .016), (.0665, z + .016)], 20, 0, mat="steel", crease=40) for z in (.49, .625)]
        k.tube([(.33, .93, .70), (.325, .95, .735), (.30, 1.02, .735), (.235, 1.06, .66), (.165, 1.09, .56), (.14, 1.13, .50)], .0105, 8, mat="braid", step=.05); k.tube([(.355, .955, .455), (.33, 1.01, .45), (.27, 1.05, .43), (.2, 1.07, .37)], .0125, 8, mat="braid", step=.06, far=False); k.tube([(.336, .926, .690), (.330, .930, .706)], .013, 6, smooth=False, mat="fit_blue", far=False)
        with k.on(mat="bottle", look=dict(liquid=.655)):
            b = k.prism(rounded(.112, .150, .022, 2, (.380, 1.075)), .588, .716, .008); k.mark(b, "seam", [(.324, 1.02, .652), (.324, 1.13, .652)], width=.004, h=.002); k.mark(k.charts[-3:], "label", (.324, 1.075, .668), size=(.045, .022), text="MAX|MIN", ink=(.05, .05, .05), paper=None)
        with k.on(at=shift(.392, 1.052, .716)): k.lathe([(.024, 0), (.024, .010)], 14, 6, mat="bottle"); k.lathe([(.029, .010), (.029, .026), (.025, .030), (0, .030)], 16, 6, mat="cap_blue")
        k.box((.32, .995, .578), (.445, 1.155, .586), .001, mat="zinc", far=False); k.tube([(.352, 1.146, .70), (.342, 1.162, .708), (.30, 1.165, .725), (.20, 1.12, .70), (.10, 1.10, .665), (.03, 1.105, .632)], .0088, 7, mat="hose", step=.055)
        # heater hoses
        k.tube([(.062, 1.135, .610), (.070, 1.095, .625), (.055, .97, .672), (.035, .90, .698), (.02, .853, .70)], .0115, 8, mat="hose", step=.055); k.tube([(.095, 1.135, .585), (.118, 1.08, .600), (.135, .97, .655), (.13, .90, .690), (.122, .853, .705)], .0115, 8, mat="hose", step=.055); k.clamp((.0665, 1.113, .6185), (.2, -.9, .3), .0115, .009)


def brakes(k):
    """Left side by the bulkhead: servo, master cylinder with its vessel, lines."""
    x, z = -.322, .702
    with k.on(look=dict(dust=.6, mud=.05)):
        with k.on(at=ALONG @ shift(x, -z, 0), mat="zinc"): k.lathe([(.060, .846), (.092, .852), (.106, .866), (.110, .876), (.110, .884), (.106, .888), (.100, .904), (.074, .922), (.040, .928), (.036, .936), (0, .936)], 26, 10); [k.bolt((.050 * math.cos(q), .050 * math.sin(q), .926), (0, 0, 1), .015, .008) for q in np.radians((45, 225))]
        with k.on(at=ALONG @ shift(x, -z, 0), mat="cast"): k.lathe([(.034, .936), (.034, .944), (.0205, .946), (.0205, 1.058), (.015, 1.064), (0, 1.064)], 14, 6)
        v = k.box((x - .024, .950, z + .026), (x + .026, 1.052, z + .070), .006, mat="bottle", look=dict(liquid=z + .052)); k.box((x - .014, .965, z + .012), (x + .014, 1.038, z + .030), .003, (0, 0), mat="bottle", far=False)
        for y in (.976, 1.026):
            with k.on(at=shift(x + .001, y, z + .070)): k.lathe([(.0195, 0), (.0195, .012), (.016, .015), (0, .015)], 14, 0, mat="black")
        for i, (y, e) in enumerate(((.965, (-.436, 1.12, .60)), (1.000, (-.436, 1.20, .575)), (1.035, (-.30, .86, .56)))): k.bolt((x + .020 * (1 if i == 2 else -1), y, z), (1 if i == 2 else -1, 0, 0), .012, .010, mat="brass"); s = 1 if i == 2 else -1; k.tube([(x + s * .024, y, z), (x + s * .045, y + .004, z + .002), (x + s * .056, y + .022, z - .022), (x + s * .050, y + .04 * -s, z - .075), e], .0030, 5, mat="copper", step=.06, bend=26, far=False)
        k.tube([(x + .055, .926, z + .055), (x + .070, .945, z + .066), (x + .120, 1.02, z + .055), (x + .128, 1.12, z + .010), (x + .108, 1.170, z - .012)], .0095, 7, mat="hose", step=.055)
        with k.on(at=ALONG @ shift(-.168, -.735, 0)): k.lathe([(.022, .850), (.022, .856), (.0145, .858), (.0145, .935), (0, .940)], 12, 6, mat="cast"); k.box((-.017, -.050, .872), (.017, -.013, .915), .004, mat="bottle", far=False)


def looms(k):
    with k.on(mat="tape", look=dict(dust=.7)):
        left = [(-.12, .858, .705), (-.17, .866, .690), (-.21, .872, .650), (-.33, .862, .565), (-.422, .87, .56), (-.434, .95, .650), (-.436, 1.05, .706), (-.436, 1.20, .728), (-.436, 1.35, .722), (-.436, 1.47, .684), (-.436, 1.57, .610), (-.440, 1.660, .60), (-.49, 1.705, .645), (-.545, 1.745, .640)]; k.tube(left, .0078, 6, step=.06); right = [(.33, .848, .70), (.36, .83, .66), (.434, .83, .60), (.437, .92, .640), (.437, 1.05, .565), (.437, 1.18, .562), (.437, 1.35, .560), (.437, 1.55, .56), (.446, 1.65, .59), (.49, 1.70, .645), (.545, 1.745, .640)]; k.tube(right, .0062, 6, step=.06)
        for p, d in (((-.436, 1.05, .706), (0, 1, .35)), ((-.436, 1.20, .728), (0, 1, 0)), ((-.436, 1.35, .722), (0, 1, -.15)), ((-.436, 1.47, .684), (0, 1, -.6)), ((-.33, .862, .565), (1, 0, 0))): k.clamp(p, d, .0082, .006, (1, 0, .2), mat="tie")
        k.tube([(-.436, 1.35, .722), (-.41, 1.36, .715), (-.33, 1.40, .705), (-.27, 1.52, .735), (-.24, 1.60, .725), (-.215, 1.625, .68)], .0042, 5, far=False)
    # coil, relays, fuse box on the left wall
    with k.on(look=dict(dust=.55)):
        with k.on(at=frame((-.414, 1.085, .640), (1, 0, 0), (0, 1, 0))): k.lathe([(0, 0), (.026, 0), (.027, .004), (.027, .092), (.024, .095)], 16, 6, mat="coil"); k.lathe([(.024, .095), (.022, .103), (.010, .108), (.008, .122), (0, .122)], 14, 0, mat="black"); k.lathe([(.0272, .035), (.0285, .035), (.0285, .055), (.0272, .055)], 16, 0, mat="steel", crease=40)
        k.tube([(-.414, 1.205, .640), (-.412, 1.222, .642), (-.36, 1.225, .685), (-.24, 1.16, .735), (-.12, 1.06, .715), (.03, 1.005, .635), (.055, 1.030, .595)], .0042, 6, mat="lead", step=.055)
        f = k.box((-.446, 1.255, .565), (-.398, 1.375, .655), .005, mat="black"); k.box((-.4465, 1.252, .655), (-.395, 1.378, .667), .003, mat="plastic", far=False); [k.box((-.440, y, .545), (-.412, y + .024, .590), .002, mat=m, far=False) for y, m in ((1.392, "black"), (1.422, "zinc"))]
        [k.wire([(-.400, 1.27 + .02 * i, .575), (-.388, 1.27 + .021 * i, .560), (-.392, 1.24 + .012 * i, .50 - .006 * i), (-.43, 1.15, .53)], .0026, m) for i, m in enumerate(("wire_red", "wire_yellow", "wire_blue", "wire_white"))]


def brace(k):
    """Bar between the strut towers over the engine."""
    with k.on(mat="alu", look=dict(dust=.4, wear=.6, skin=2)):
        k.tube([(-.50, 1.212, .7855), (-.42, 1.212, .7835), (-.2, 1.212, .7805), (0, 1.212, .7795), (.2, 1.212, .7805), (.42, 1.212, .7835), (.50, 1.212, .7855)], .0125, 10, step=.06)
        for s, M in SIDES:
            with k.on(at=M): k.sweep([(.488, 1.212, .7845), (.515, 1.212, .7825), (.548, 1.212, .7805), (.60, 1.212, .7835)], rounded(.044, .006, .002, 1), up=(0, 0, 1), mat="zinc", caps=(1, 1))
