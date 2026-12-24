"""The film's own sound as WAV files, to compare the live version with (compare.py). Not part of the game.

    FILM_DIR=... BUILD_DIR=... python pipeline/audio/reference.py [shot ...]        -> BUILD_DIR/audio/ref/

part_<name>.wav   one part of the sound in the cabin for the whole drive, before the recorder (engine, turbo, gears, tyres, ...)
cabin.wav         the whole drive as the recorder in the car hears it, with the gain of the main shot and the master of the film
source_<name>.wav one dry source of the car, one metre away (tail, bay, gear, front, rear, body)
out_<shot>.wav    a camera beside the road, for the whole length of its path, with the wood, the hand on the fader and the master of the film
With names of shots only those are made again."""
import json, os, sys, time
sys.dont_write_bytecode = True
FILM = os.environ["FILM_DIR"]; OUT = os.path.join(os.environ["BUILD_DIR"], "audio", "ref"); sys.path.insert(0, os.path.join(FILM, "assets")); os.makedirs(OUT, exist_ok=True)
import numpy as np
from scipy.io import wavfile
from sound_dsp import *
import mix as MX, sound as SD, sound_space as P, sound_meter as M

HERO = 2.0368745739860743, 560 * 1600                                                              # the main shot: start on the clock of the drive, samples
SHOTS = "front side wheel rear hairpin drone jump final".split(); GAIN = 1.527                      # dB, what the master of the film added (mix.master, measured on the whole film)
T0 = time.time(); say = lambda *a: print(f"{time.time() - T0:5.0f} s", *a, flush=True)
loud = lambda x, p=90, w=.4, h=.1: float(np.percentile(M.lufs_of(M.blocks(x, w, h)[0]), p))
def save(name, x): x = np.asarray(x, np.float32); wavfile.write(os.path.join(OUT, name + ".wav"), SR, x if x.ndim == 2 else np.stack([x, x], 1))
def master(X): X = hpf(X, 24, 2); m, s = X.mean(1), (X[:, 0] - X[:, 1]) / 2; s = s - lp(s, 110, 2); return limit(compress(np.stack([m + s, m - s], 1), -13, 1.6, .020, .22, 8) * db(GAIN), MX.CEIL)

run = SD.load_run(); S, X, W = SD.sources(run); say("sources"); only = sys.argv[1:]; info = {}
if not only:
    G = SD.inside(S, X); [save("part_" + k, v) for k, v in G.items()]; a = int(round(HERO[0] * SR)); y = SD.box(sum(G.values())); g = MX.LOUD["hero"] - loud(MX.cabin({"all": sum(G.values())}, *HERO, keys=("all",))); save("cabin", master(y * db(g))); say(f"cabin, gain of the main shot {g:.3f} dB")
O = SD.outside(S, X); [save("source_" + k, v) for k, v in O.items() if not only]; wood = P.forest(8 * SR); wood *= db(-36 - M.integrated(wood))
for shot in only or SHOTS:
    M_, t0, ok = P.path(shot, run); b = t0 + len(M_) / MX.FPS; dry, echo, q = P.listen(shot, t0, b, O, run); m = dry + echo; k = db(MX.LOUD[shot] - loud(m, 90, .4, .05)); m = m * MX.ride(m * k, .16 if shot == "final" else .40)[:, None] * k + wood[:len(m)] * (1.8 if shot == "final" else 1); save("out_" + shot, master(m)); r = np.interp(np.linspace(t0, b, 9), *q["r"]); info[shot] = dict(t0=float(t0), seconds=len(m) / SR, open=q["open"], gain=float(20 * np.log10(k)), metres=[round(float(v), 1) for v in r]); say(shot, info[shot])
if not only: json.dump(info, open(os.path.join(OUT, "shots.json"), "w"), indent=1)
