"""Small helpers for OpenEXR pictures outside Blender (needs the package "openexr")."""
import numpy as np


def read_exr(path):
    """(h, w, channels) float32; RGB or RGBA order if these channels exist."""
    import OpenEXR
    with OpenEXR.File(path, separate_channels=True) as f:
        c = f.channels(); names = list(c)
        for want in (("R", "G", "B", "A"), ("R", "G", "B")):
            if all(k in c for k in want): return np.stack([c[k].pixels for k in want], -1).astype(np.float32)
        return np.stack([c[k].pixels for k in names], -1).astype(np.float32)


def write_exr(path, a, half=True):
    import OpenEXR
    a = np.asarray(a, np.float16 if half else np.float32); a = np.ascontiguousarray(a)
    with OpenEXR.File({"compression": OpenEXR.ZIP_COMPRESSION, "type": OpenEXR.scanlineimage}, {"RGBA" if a.shape[-1] == 4 else "RGB": a}) as f: f.write(path)


def tonemap(a, ev=0.0):
    """Quick look for humans: exposure, soft shoulder, sRGB. uint8."""
    x = np.maximum(np.nan_to_num(a[..., :3]), 0) * 2.0 ** ev; x = (x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14); x = np.clip(x, 0, 1); return np.round(np.where(x < .0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - .055) * 255).astype(np.uint8)
