"""Proof page beside Cycles: pictures of in_shot.mjs (folder view/) against the references of in_ref.py (folder ref/), whole picture and details at 200 %, numbers per region.
Usage: python in_compare.py base|nrm|orm|white|fill|lit [view=<name>] [ref=<name>] [crops=1] [gain=1]     writes shots/car_in/<what>_*.png (left = game, right = Cycles)"""
import os, sys, json; HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.normpath(os.path.join(HERE, "..", "..")); sys.path.insert(0, os.path.join(GAME, "pipeline", "lib"))
import numpy as np
from PIL import Image, ImageDraw
from exr import read_exr
A = os.environ["BUILD_DIR"] + "/car_in"; OUT = os.path.join(GAME, "shots", "car_in"); LUM = np.array([.2126, .7152, .0722], "f4")
# regions (x0, y0, x1, y1 at 2560 x 1440) for numbers and details for the eye
REG = dict(helmet_white=(300, 300, 380, 360), helmet_red=(30, 700, 330, 860), suit_arm=(700, 1200, 900, 1300), glove_r=(1000, 960, 1070, 1060), harness=(60, 1130, 300, 1220), dash_top=(1000, 850, 1700, 880), dash_face=(1700, 960, 2300, 1000), dash_low=(2050, 1100, 2100, 1300), panel=(1290, 1040, 1350, 1100), door_r=(2480, 900, 2540, 1000), door_l=(330, 900, 560, 960), tube_A_left=(520, 330, 560, 560), tube_top_left=(30, 60, 380, 130), rollbar=(700, 140, 2300, 170), tube_A_right=(2390, 300, 2420, 800), headliner=(700, 20, 1100, 50), seat=(100, 1150, 250, 1300), rim=(700, 740, 780, 765), wheel_plate=(730, 930, 860, 1040), knob=(1270, 1310, 1340, 1370))
CROPS = dict(panel=(1240, 1000), dash=(1580, 1020), wheel=(560, 700), glove=(860, 880), helmet=(0, 420), harness=(0, 960), sleeve=(560, 1080), dash_r=(1840, 820), roofbar=(1240, 0), pillar=(2200, 600), roof_l=(0, 0), radio=(1560, 1080))


def srgb(x): x = np.clip(x, 0, 1); return np.where(x < .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)
def view(n): q = json.load(open(f"{A}/view/{n}.json")); return np.fromfile(f"{A}/view/{n}.bin", "f2").reshape(q["h"], q["w"], 4)[..., :3].astype("f4")
def ref(n): return read_exr(f"{A}/ref/{n}.exr")[..., :3].astype("f4")


def main():
    a = [x for x in sys.argv[1:] if "=" not in x]; o = dict(x.split("=", 1) for x in sys.argv[1:] if "=" in x); what = a[0]; g = view(o.get("view", {"white": "prt"}.get(what, what))) * float(o.get("gain", 1)); r = ref(o.get("ref", {"lit": "sky"}.get(what, what))); os.makedirs(OUT, exist_ok=True); data = what in ("nrm", "orm")
    ev = float(o.get("ev", 1)); show = (lambda x: np.clip(x, 0, 1)) if data else (lambda x: srgb(x * ev)) if what == "base" else (lambda x: srgb(1 - np.exp(-x * ev)))
    print("%-14s %28s %28s   ratio" % ("region", "game", "Cycles"))
    for k, (x0, y0, x1, y1) in REG.items():
        p, q = g[y0:y1, x0:x1].mean((0, 1)), r[y0:y1, x0:x1].mean((0, 1)); print("%-14s %28s %28s   %5.2f   %+.2f stops" % (k, np.round(p, 4), np.round(q, 4), (p @ LUM) / max(q @ LUM, 1e-6), np.log2(max(p @ LUM, 1e-6) / max(q @ LUM, 1e-6))))
    d = np.abs(show(g) - show(r)).mean(-1); print("mean difference on screen %.2f %%, 99th percentile %.1f %%" % (100 * d.mean(), 100 * np.quantile(d, .99))); im = lambda x: Image.fromarray((x * 255 + .5).astype("u1")); h, w = g.shape[:2]; half = lambda x: im(show(x)).resize((w // 2, h // 2), Image.LANCZOS)
    s = Image.new("RGB", (w // 2 * 2 + 8, h // 2 * 2 + 8), (30, 30, 30)); s.paste(half(g), (0, 0)); s.paste(half(r), (w // 2 + 8, 0)); q = (show(g) - show(r)).mean(-1); s.paste(im(np.clip(np.stack([np.maximum(q, 0), 0 * q, np.maximum(-q, 0)], -1) * 4, 0, 1)).resize((w // 2, h // 2)), (0, h // 2 + 8)); s.save(f"{OUT}/{what}_all.png")
    if o.get("crops", "1") == "1":
        names = o["only"].split(",") if "only" in o else list(CROPS)
        for k in names: x, y = CROPS[k]; cw, ch = 480, 360; c = Image.new("RGB", (cw * 4 + 8, ch * 2), (30, 30, 30)); [c.paste(im(show(t[y:y + ch, x:x + cw])).resize((cw * 2, ch * 2), Image.NEAREST), (i * (cw * 2 + 8), 0)) for i, t in enumerate((g, r))]; c.save(f"{OUT}/{what}_{k}.png")


if __name__ == "__main__": main()
