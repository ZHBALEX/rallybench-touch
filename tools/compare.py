"""Picture of the film (linear EXR from the renderer) beside the same picture of the game, and what is different, in numbers.

    BUILD_DIR=... python tools/compare.py world 150 [270 420 ...]      the world without the car, frames of the main shot
    BUILD_DIR=... python tools/compare.py full 150                     with the cabin
    options: ev=2 (exposure in stops for looking), out=shots/app/compare, more="&no=probes", keep=1 (reuse the last picture of the game), on=local|remote

References: $BUILD_DIR/ref/{world,full}_%04d.exr. Every number is measured in linear light before lens and film, both pictures have the same exposure.
stops = log2(game / film) of the mean brightness; dark / bright = the same for the 10th and 90th percentile; r/g and b/g = colour of the mean, film → game; detail = strength of fine structure, game / film."""
import os, sys, json, subprocess
import numpy as np
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.dirname(HERE); sys.path.insert(0, os.path.join(GAME, "pipeline", "lib"))
from exr import read_exr

A = [a for a in sys.argv[1:] if "=" not in a or a.startswith("&")]; O = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a and not a.startswith("&"))
which, frames = A[0], [int(x) for x in A[1:]] or [150]; EV = float(O.get("ev", 2)); OUT = os.path.abspath(O.get("out", os.path.join(GAME, "shots", "app", "compare"))); BUILD = os.environ.get("BUILD_DIR", os.path.join(os.path.dirname(GAME), "build"))
LUM = np.array([.2126, .7152, .0722], np.float32)


def curve(a, ev=EV):
    """Simple film curve for looking."""
    x = np.maximum(np.nan_to_num(a[..., :3]), 0) * 2.0 ** ev; x = np.clip((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0, 1); return np.where(x < .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055)


def shrink(a, w, h):
    """Mean over areas, any ratio."""
    H, W = a.shape[:2]
    if W % w == 0 and H % h == 0: return a.reshape(h, H // h, w, W // w, -1).mean((1, 3))
    return np.stack([np.asarray(Image.fromarray(a[..., k].astype(np.float32)).resize((w, h), Image.BOX)) for k in range(a.shape[-1])], -1)


def blur(a, n):
    k = 2 * n + 1; p = np.pad(a, ((n + 1, n), (n + 1, n)) + ((0, 0),) * (a.ndim - 2), "edge").cumsum(0).cumsum(1); return (p[k:, k:] - p[:-k, k:] - p[k:, :-k] + p[:-k, :-k]) / k ** 2


def compare(frame):
    ref = read_exr(os.path.join(BUILD, "ref", f"{which}_{frame:04d}.exr"))[..., :3]; h, w = ref.shape[:2]; tmp = os.path.join(BUILD, "app", f"{which}_{frame:04d}"); os.makedirs(OUT, exist_ok=True)
    if O.get("keep") != "1": subprocess.run(["node", os.path.join(HERE, "compare.mjs"), "frame" if which == "full" else "world", f"/?film={frame}" + ("" if which == "full" else "&no=car,rain,outside") + O.get("more", ""), tmp, f"w={w}", f"h={h}"] + ([f"on={O['on']}"] if "on" in O else []), check=True, cwd=GAME)
    info = json.load(open(os.path.join(tmp, "info.json"))); game = np.fromfile(os.path.join(tmp, "picture.bin"), np.float16).reshape(info["h"], info["w"], 4).astype(np.float32)[..., :3]; game = np.nan_to_num(shrink(game, w, h) if game.shape[:2] != (h, w) else game); q = info["regions"]
    reg = np.asarray(Image.fromarray(np.fromfile(os.path.join(tmp, "regions.bin"), np.uint8).reshape(q["h"], q["w"])).resize((w, h), Image.NEAREST)); L, G = ref @ LUM, game @ LUM; fine = lambda a: np.abs(a - blur(a, 2)) / (blur(a, 4) + 1e-4); Lf, Gf = fine(L), fine(G); rows = [("region", "share", "film", "game", "stops", "dark", "bright", "r/g", "b/g", "detail")]
    for k, name in list(enumerate(q["names"])) + [(-1, "all")]:
        m = reg == k if k >= 0 else np.ones_like(reg, bool)
        if m.mean() < .003: continue
        a, b = ref[m].mean(0), game[m].mean(0); la, lb = float(a @ LUM), float(b @ LUM); lg = lambda x, y: np.log2(max(y, 1e-6) / max(x, 1e-6)); p = [np.percentile(x[m], (10, 90)) for x in (L, G)]
        rows.append((name, f"{100 * m.mean():.0f} %", f"{la:.4f}", f"{lb:.4f}", f"{lg(la, lb):+.2f}", f"{lg(p[0][0], p[1][0]):+.2f}", f"{lg(p[0][1], p[1][1]):+.2f}", f"{a[0] / a[1]:.2f}→{b[0] / b[1]:.2f}", f"{a[2] / a[1]:.2f}→{b[2] / b[1]:.2f}", f"{Gf[m].mean() / max(Lf[m].mean(), 1e-6):.2f}"))
    print(f"\n{which} {frame}" + (f"   without {', '.join(info['missing'])}" if info["missing"] else "")); [print("  ".join(str(c).rjust(9) if i else str(c).ljust(10) for i, c in enumerate(r))) for r in rows]
    # brightness ratio of large areas: blue = the game is darker, red = brighter, white = equal; two stops at the ends
    s = np.clip(np.log2((blur(G, 6) + 2e-4) / (blur(L, 6) + 2e-4)) / 2, -1, 1)[..., None]; diff = np.where(s < 0, 1 + s * np.array([.9, .6, .1]), 1 - s * np.array([.1, .6, .9])) * .92
    pics = [curve(ref), curve(game), diff]; W = w * 3 + 20; line = max(16, w // 48); sheet = np.zeros((h + line * (len(rows) + 2), W, 3), np.uint8) + 14
    for i, a in enumerate(pics): sheet[:h, i * (w + 10):i * (w + 10) + w] = np.round(np.clip(a, 0, 1) * 255)
    im = Image.fromarray(sheet); D = ImageDraw.Draw(im); F = None
    for f in ("/System/Library/Fonts/Menlo.ttc", os.path.expandvars("%WINDIR%/Fonts/consola.ttf"), "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"):
        if os.path.exists(f): F = ImageFont.truetype(f, int(line * .72)); break
    for i, t in enumerate((f"film   {which} {frame}   exposure {EV:+g}", "game", "game / film: blue = darker, red = brighter, full colour = two stops")): D.text((i * (w + 10) + 8, h + line * .3), t, fill=(235, 230, 220), font=F)
    for i, r in enumerate(rows): D.text((8, h + line * (1.5 + i)), "  ".join(str(c).rjust(11) if j else str(c).ljust(11) for j, c in enumerate(r)), fill=(190, 200, 195), font=F)
    f = os.path.join(OUT, f"{which}_{frame:04d}.png"); im.save(f); print(f); return rows


if __name__ == "__main__":
    for f in frames: compare(f)
