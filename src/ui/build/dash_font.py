"""dash_outlines.json (see dash_outlines.py) -> src/ui/dashfont.ts: the characters of the dash display as SVG path strings, 1000 units per em, y down, baseline at 0.
    python src/ui/build/dash_font.py BUILD_DIR/ui/dash_outlines.json src/ui/dashfont.ts"""
import json, sys
src, dst = sys.argv[1:3]; D = json.load(open(src)); KEEP = "0123456789.:+−/%°ABCDEFGHIJKLMNOPQRSTUVWXYZabhikmnprs"
# the minus is the horizontal stroke of the plus (points of the path without their handles)
xs, ys = [sorted({v for d in D["glyphs"]["+"]["d"] for v in d[k::6]}) for k in (0, 1)]; line = lambda a, b: [*a, *b, *b]
q = [(xs[0], ys[2]), (xs[-1], ys[2]), (xs[-1], ys[1]), (xs[0], ys[1])]; D["glyphs"]["−"] = dict(adv=D["glyphs"]["+"]["adv"], d=[q[0] + tuple(v for k in range(4) for v in line(q[k], q[(k + 1) % 4]))])


def path(ds):
    out = []
    for d in ds:
        v = [round(c * 1000) * (1 if i % 2 == 0 else -1) for i, c in enumerate(d)]; x, y = v[:2]; s = f"M{x} {y}"
        for i in range(2, len(v), 6):
            a = v[i:i + 6]; straight = lambda p, q, r: abs((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) <= 2 * max(1, abs(r[0] - p[0]) + abs(r[1] - p[1]))
            if a[4:] == [x, y]: continue
            if straight((x, y), a[0:2], a[4:]) and straight((x, y), a[2:4], a[4:]): s += f"L{a[4]} {a[5]}"
            else: s += f"C{a[0]} {a[1]} {a[2]} {a[3]} {a[4]} {a[5]}"
            x, y = a[4:]
        out.append(s + "Z")
    return "".join(out).replace(" -", "-")


rows = [f"  {json.dumps(c, ensure_ascii=False)}: [{round(D['glyphs'][c]['adv'] * 1000)}, '{path(D['glyphs'][c]['d'])}']," for c in " " + KEEP]
open(dst, "w").write("/** Characters of the dash display: outlines of the built-in font of Blender, which the film uses there. Made by build/dash_font.py, do not edit.\n"
                     " * [advance, SVG path], 1000 units per em, baseline y = 0, y down. Digits are 500 wide. */\nexport const DASH_FONT: Record<string, [number, string]> = {\n" + "\n".join(rows) + "\n};\n"
                     f"/** Text that is centred vertically in Blender has its baseline this far below the given point (em). */\nexport const DASH_BASELINE = {-D['baseline_shift']:.3f};\n")
print(dst, sum(map(len, rows)) // 1024, "kB")
