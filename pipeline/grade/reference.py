"""Pictures for the comparison in test/post.html: raw renders and what the film's own grade makes of them.

    export FILM_DIR=<film project> BUILD_DIR=<folder>
    python pipeline/grade/reference.py test/post_data name=picture.exr,look[,key=value ...] [...]

Each argument gives one file name.pack: raw f16 [h, w, 4] (linear, film units), film u16 [h, w, 3] = the finished picture of post.py without grain, grain u8 [h, w, 3] = with grain.
look = a preset of post.py with the changes of the final cut list, further options as in post.py, and sun=x/y/radius/red/green/blue paints a disc of this radiance (pixels, film units).
The water on the front glass (lens) is always left out, the game has its own rain. Without ev=... the exposure is the one for the metered level of this single picture."""
import json, os, sys, time
sys.dont_write_bytecode = True
FILM, HERE = os.environ["FILM_DIR"], os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [FILM + "/assets", HERE + "/../lib"]
import numpy as np
import post
from exr import read_exr
from pack import write_pack

CUT = {c["shot"]: c for c in json.load(open(FILM + "/assets/cut_final.json"))}


def steady(o, m):
    """Exposure that the camera man of the film ends at when the metered level stays at m."""
    d = m - o["key"]; d += (o["close"] - 1) * .5 * (d + np.sqrt(d * d + .09) - .3); return float(o["ev"] - o["auto"] * d)


for arg in sys.argv[2:]:
    name, rest = arg.split("=", 1); fn, look, *more = rest.split(","); o = {**post.LOOK, **post.PRESET[look], "shot": look}; o.update({k: v for k, v in CUT.get(look, {}).items() if k in post.LOOK}); given = dict(x.split("=") for x in more); fr = int(given.pop("frame", 1)); sun = [float(v) for v in given.pop("sun", "").split("/") if v]
    a = read_exr(fn)[..., :3].copy()
    if sun: y, x = np.mgrid[:a.shape[0], :a.shape[1]]; k = np.clip(sun[2] + .5 - np.hypot(x + .5 - sun[0], y + .5 - sun[1]), 0, 1)[..., None]; a = a * (1 - k) + k * np.array(sun[3:], a.dtype)
    raw = np.concatenate([a, np.ones_like(a[..., :1])], -1).astype(np.float16); a = np.nan_to_num(raw[..., :3].astype(np.float32), nan=0, posinf=120, neginf=0).clip(0, 120); level = post.meter(a); ev = float(given.pop("ev", steady(o, level))); o.update({k: float(v) for k, v in given.items()}); o["lens"] = 0.0
    out = {}; t = time.time()
    for k in ("film", "grain"): p = post.grade(a, {**o, **({"grain": 0} if k == "film" else {})}, post.Display("FILM", "", o["contrast"], o["sat"]), fr, ev); out[k] = np.round(p * 65535).astype(np.uint16) if k == "film" else np.round(p * 255).astype(np.uint8)
    n = write_pack(f"{sys.argv[1]}/{name}.pack", dict(look=look, frame=fr, ev=ev, level=level, sun=sun, options={k: v for k, v in o.items() if isinstance(v, (int, float))}), dict(raw=raw, **out), gz=True); print(name, raw.shape, f"level {level:.2f}, exposure {ev:.2f}, {n / 1e6:.1f} MB, {time.time() - t:.1f} s", flush=True)
