"""Outlines of the lettering on the dash display, taken from the film's own scene (Blender's built-in font), so that the live display of the game has exactly the same characters.
Run in Blender:  blender -b --factory-startup --python src/ui/build/dash_outlines.py
Reads FILM_DIR/assets/steering_wheel.blend, writes BUILD_DIR/ui/dash_outlines.json. dash_font.py turns that into src/ui/dashfont.ts.

glyphs[c] = {adv, d: [[x0, y0, cx1, cy1, cx2, cy2, x, y, ...] ...]}: closed cubic paths, size 1, baseline y = 0, x = 0 at the pen position.
film[name] = the text objects of the film in the frame of the display (metres): bounding box, size, alignment - the ground truth for the layout."""
import bpy, json, os, sys
sys.dont_write_bytecode = True
FILM, OUT = os.environ["FILM_DIR"], os.path.join(os.environ["BUILD_DIR"], "ui"); os.makedirs(OUT, exist_ok=True)
CHARS = "0123456789 .,:+-/%°'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

bpy.ops.wm.open_mainfile(filepath=os.path.join(FILM, "assets", "steering_wheel.blend"))
film_text = {o.name: o for o in bpy.data.objects if o.type == "FONT" and o.parent and o.parent.name.startswith("Display")}
font = next(iter(film_text.values())).data.font; print("FONT", font.name, font.filepath, "blender", bpy.app.version_string)


def splines(o):
    """Closed cubic paths of a text object in its own units."""
    deps = bpy.context.evaluated_depsgraph_get(); c = o.evaluated_get(deps).to_curve(deps, apply_modifiers=False); out = []
    for s in c.splines:
        p = s.bezier_points; n = len(p); d = [p[0].co.x, p[0].co.y]
        for i in range(n): a, b = p[i], p[(i + 1) % n]; d += [a.handle_right.x, a.handle_right.y, b.handle_left.x, b.handle_left.y, b.co.x, b.co.y]
        out.append(d)
    o.evaluated_get(deps).to_curve_clear(); return out


def make(body, size=1.0, ax="LEFT", ay="TOP_BASELINE"):
    cu = bpy.data.curves.new("t", "FONT"); cu.body, cu.size, cu.font = body, size, font; cu.align_x, cu.align_y = ax, ay
    o = bpy.data.objects.new("t", cu); bpy.context.scene.collection.objects.link(o); bpy.context.view_layer.update(); return o


def drop(o): cu = o.data; bpy.data.objects.remove(o); bpy.data.curves.remove(cu)


def box(paths): xs = [v for d in paths for v in d[0::2]]; ys = [v for d in paths for v in d[1::2]]; return [min(xs), min(ys), max(xs), max(ys)]


h = make("H"); h0 = box(splines(h))[0]; drop(h); glyphs = {}
for c in CHARS:
    a = make(c); d = splines(a) if c != " " else []; drop(a)
    b = make(c + "H"); q = splines(b); drop(b); nH = 1; hx = min(q[-1][0::2]); glyphs[c] = dict(adv=round(hx - h0, 5), d=[[round(v, 5) for v in p] for p in d])
film = {}
for n, o in film_text.items(): cu = o.data; film[n] = dict(body=cu.body, size=cu.size, align=[cu.align_x, cu.align_y], loc=list(o.location), box=box(splines(o)))
# where "centre" is for this font: the shift of the baseline in units of the size
y = {ay: box(splines(make("H", 1, "LEFT", ay)))[1] for ay in ("TOP_BASELINE", "CENTER")}
json.dump(dict(font=font.name, baseline_shift=y["CENTER"] - y["TOP_BASELINE"], glyphs=glyphs, film=film), open(os.path.join(OUT, "dash_outlines.json"), "w"))
for n, f in film.items(): print(n, f)
print("shift", y, "advances", {c: glyphs[c]["adv"] for c in "0123456789HO "}, "H box", box(glyphs["H"]["d"]), "5 box", box(glyphs["5"]["d"]))
