"""The exposure of the cockpit shot of the film, frame by frame, for comparisons of the game with frames of the film (build.py puts it into film.pack as meta.exposure).

    export FILM_DIR=<film project> BUILD_DIR=<folder>
    python pipeline/grade/exposure.py          needs $BUILD_DIR/grade/meter_%04d.exr = small raw renders of every fifth frame of the shot (1, 6, 11 …), -> $BUILD_DIR/grade/exposure.json

The film's own functions measure the light and follow it. The renders come without rain on the glass, so the result lies about .1 stop below the exposure of the finished film."""
import glob, json, os, re, sys
sys.dont_write_bytecode = True
FILM, BUILD, HERE = os.environ["FILM_DIR"], os.environ["BUILD_DIR"], os.path.dirname(os.path.abspath(__file__)); sys.path[:0] = [FILM + "/assets", HERE + "/../lib"]
import numpy as np
import post
from exr import read_exr

src = BUILD + "/grade/meter_%04d.exr"; have = sorted(int(re.search(r"meter_(\d+)", f)[1]) for f in glob.glob(BUILD + "/grade/meter_*.exr")); frames = list(range(have[0], have[-1] + 1))
missing = sorted({*frames[::5], frames[-1]} - {*have})
if missing: raise SystemExit(f"meter renders are missing: {missing}")
post.read = lambda fn: np.nan_to_num(read_exr(fn)[..., :3]).clip(0, 120).repeat(8, 0).repeat(8, 1)          # the film takes every eighth pixel of a large picture, here every pixel of a small one
ev = post.exposure_track(frames, src, {**post.LOOK, **post.PRESET["hero"]}); ev = [round(ev[f], 3) for f in frames]
json.dump(dict(first=frames[0], fps=30, ev=ev), open(BUILD + "/grade/exposure.json", "w")); print(f"{len(ev)} frames, exposure {min(ev)} … {max(ev)} stops")
