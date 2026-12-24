"""Atlas of the wiper from the baked maps: python pipeline/rain/wiper_atlas.py   (BUILD_DIR; numpy, pillow). Reads BUILD_DIR/rain/wiper_maps.npz, writes public/assets/rain/wiper_{base,nrm,orm}.avif (contents as in docs/ASSETS.md)."""
import os
import numpy as np
from PIL import Image
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets", "rain"); z = {k: v.astype(np.float32) for k, v in np.load(os.path.join(os.environ["BUILD_DIR"], "rain", "wiper_maps.npz")).items()}
z = {k: (v[0::2, 0::2] + v[1::2, 0::2] + v[0::2, 1::2] + v[1::2, 1::2]) / 4 for k, v in z.items()}                    # half size: still 1.8 texels per mm
srgb = lambda x: np.where(x < .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)


def save(name, a): p = os.path.join(OUT, f"wiper_{name}.avif"); Image.fromarray(np.clip(np.round(a * 255), 0, 255).astype(np.uint8)).save(p + ".tmp", format="AVIF", quality=85, subsampling="4:4:4", speed=4); os.replace(p + ".tmp", p); print(name, a.shape, os.path.getsize(p), "bytes")


save("base", srgb(np.clip(z["base"], 0, 1))); save("nrm", np.concatenate([z["nrm"][..., :2], z["ao"][..., None] ** .8], -1)); save("orm", np.stack([z["coat"], z["rough"], z["metal"]], -1))
