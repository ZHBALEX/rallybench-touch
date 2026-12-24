"""Puts pictures of Cycles and of the game side by side and measures how far they are apart.
   python pipeline/road/compare.py ref.exr game.npy out_prefix [ev=1] [crops=x:y,x:y] [dist=game_rel.npy]
Writes <prefix>_full.png (Cycles above, game below), <prefix>_crops.png (240 x 135 pixels around the places, 4 x as large: left Cycles, right game) and prints mean colours, contrast and grain in a grid of cells."""
import sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib"))
import numpy as np
from exr import read_exr
from PIL import Image, ImageDraw

o = dict(a.split("=", 1) for a in sys.argv[4:]); ev = 2.0 ** float(o.get("ev", 1)); rd = lambda p: (np.load(p) if p.endswith(".npy") else np.asarray(read_exr(p)))[..., :3].astype(np.float32); a, b = rd(sys.argv[1]), rd(sys.argv[2]); out = sys.argv[3]; H, W = a.shape[:2]


def show(c, tone=True):
    c = np.maximum(c * ev, 0); x = np.clip(c * (2.51 * c + .03) / (c * (2.43 * c + .59) + .14), 0, 1) if tone else np.clip(c, 0, 1); return (np.where(x <= .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-6) ** (1 / 2.4) - .055) * 255 + .5).astype(np.uint8)


tone = o.get("tone", "1") != "0"; A, B = show(a, tone), show(b, tone); Image.fromarray(np.concatenate([A, B])).save(out + "_full.png"); L = lambda c: c @ np.array([.2126, .7152, .0722], np.float32)
places = [tuple(int(v) for v in p.split(":")) for p in o.get("crops", "").split(",") if p]; w, h, k = [int(v) for v in o.get("size", "240:135:4").split(":")]
if places:
    sheet = Image.new("RGB", (2 * w * k + 12, len(places) * (h * k + 8))); dr = ImageDraw.Draw(sheet)
    for i, (x, y) in enumerate(places):
        x = min(max(x - w // 2, 0), W - w); y = min(max(y - h // 2, 0), H - h)
        for j, q in enumerate((A, B)): sheet.paste(Image.fromarray(q[y:y + h, x:x + w]).resize((w * k, h * k), Image.NEAREST if k > 2 else Image.BICUBIC), (j * (w * k + 12), i * (h * k + 8)))
        dr.text((6, i * (h * k + 8) + 4), f"{x + w // 2},{y + h // 2}", fill=(255, 220, 0))
    sheet.save(out + "_crops.png")
# --- cells: mean brightness of both, ratio per channel, contrast of the fine structure (high pass of 1.5 pixels)
from scipy.ndimage import gaussian_filter      # noqa: E402
la, lb = L(a), L(b); ha, hb = la - gaussian_filter(la, 1.5), lb - gaussian_filter(lb, 1.5); n, m = [int(v) for v in o.get("grid", "8:6").split(":")]; y0 = int(o.get("top", H * .3)); print("cell x,y | mean Cycles, game, ratio | r g b ratio | contrast C, G | fine grain C, G")
for j in range(m):
    for i in range(n):
        s = np.s_[y0 + (H - y0) * j // m:y0 + (H - y0) * (j + 1) // m, W * i // n:W * (i + 1) // n]; p, q = a[s].reshape(-1, 3).mean(0), b[s].reshape(-1, 3).mean(0); x, y = la[s], lb[s]
        print(f"{W * (2 * i + 1) // (2 * n):5d},{y0 + (H - y0) * (2 * j + 1) // (2 * m):4d} | {x.mean():.4f} {y.mean():.4f} {y.mean() / max(x.mean(), 1e-6):.3f} | " + " ".join(f"{v:.3f}" for v in q / np.maximum(p, 1e-6)) + f" | {x.std() / x.mean():.3f} {y.std() / max(y.mean(), 1e-6):.3f} | {ha[s].std() / x.mean():.3f} {hb[s].std() / max(y.mean(), 1e-6):.3f}")
