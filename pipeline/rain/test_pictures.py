"""Pictures for test/rain.html from the reference renders: python pipeline/rain/test_pictures.py [frame] [folder]   (BUILD_DIR; numpy, scipy, pillow, openexr)
Reads BUILD_DIR/rain/ref/{dry,front,behind,pano}_0150.exr (ref_film.py) and BUILD_DIR/ref/world_0150.exr, writes test/rain/{world,behind,mask,pano}.avif. Light is stored as v = (log2(x + 2^-8) + 8) / 9."""
import os, sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "lib")); import exr
B = os.environ["BUILD_DIR"]; OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(HERE, "..", "..", "test", "rain"); f = int(sys.argv[1]) if len(sys.argv) > 1 else 150; os.makedirs(OUT, exist_ok=True); read = lambda p: exr.read_exr(os.path.join(B, p))[..., :3]


def save(name, a, q=88): p = os.path.join(OUT, name + ".avif"); Image.fromarray(np.clip(np.round(a * 255), 0, 255).astype(np.uint8)).save(p, quality=q, subsampling="4:4:4", speed=4); print(name, a.shape, os.path.getsize(p), "bytes")


code = lambda x: (np.log2(np.maximum(x, 0) + 2 ** -8) + 8) / 9
dry, front, world = read(f"rain/ref/dry_{f:04d}.exr"), read(f"rain/ref/front_{f:04d}.exr"), read(f"ref/world_{f:04d}.exr"); save("world", code(dry)); save("behind", code(read(f"rain/ref/behind_{f:04d}.exr"))); save("pano", code(read(f"rain/ref/pano_{f:04d}.exr"))[::2, ::2])
# the open window: where the picture with the cabin equals the picture without it
g = lambda a: nd.gaussian_filter(a, (1, 1, 0)); e = np.abs(np.log((g(front) + 1e-3) / (g(world) + 1e-3))).max(-1); m = nd.binary_opening(nd.binary_closing(e < .12, iterations=2), iterations=3); lab, n = nd.label(m); k = lab[int(front.shape[0] * .3), int(front.shape[1] * .6)]; m = nd.binary_fill_holes(nd.binary_closing(nd.binary_dilation(lab == k, iterations=1), iterations=12)); save("mask", nd.gaussian_filter(m.astype(np.float32), .6), 80)
