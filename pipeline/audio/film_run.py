"""The drive of the film as a list of states of the car, 60 per second, for the test of the live sound (test/audio.html, test/audio_render.ts).

    FILM_DIR=... python pipeline/audio/film_run.py [test/audio_run.json] [cameras.json]

Everything a CarState needs comes from sim/run.npz and from the way the film's sound reads it (foot, revs, boost). What the live engine adds by itself is taken out: the trembling of the revs, the swing after a gear change.
The second file (only for the comparison, not part of the game) holds the camera paths of the shots from outside."""
import json, os, sys
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); FILM = os.environ["FILM_DIR"]; sys.path.insert(0, os.path.join(FILM, "assets"))
import numpy as np
from sound_dsp import *
import sound as SD, sound_engine as E, sound_road as D, sound_space as P, wiper
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "..", "test", "audio_run.json"); HZ = 60

run = SD.load_run(); calm = E.slow; E.slow = lambda n, r, f, o=1: 0 * calm(n, r, f, o)                          # same random numbers, no trembling
S = E.state(run); t, tr = S["t"], S["tr"]; rpm = S["rpm"].copy(); up = lambda a: np.interp(t, tr, a)
for s, g0, g1 in S["shifts"]: q = t - s - (.045 if g1 > g0 else .040); on = q > 0; rpm[on] -= -150 * np.exp(-q[on] / .075) * np.sin(2 * np.pi * 9.5 * q[on]) if g1 > g0 else 110 * np.exp(-q[on] / .085) * np.sin(2 * np.pi * 8.5 * q[on])
rpm += 2.5 * lp0(up(np.clip(run["acz"], -12, 14)), 14, 1) - 40 * lp0(S["thr"] - lp0(S["thr"], 1.2, 1), 9, 1)
E.slow = calm; F = E.state(run); W = D.wheels(run); _, splash = D.pools(F, W); land = D.ride(F, W)[4]                       # events with their strength, as the film heard them

T = np.arange(0, S["T"] - .01, 1 / HZ); at = lambda a, x=tr: np.interp(T, x, a); fine = lambda a: a[np.minimum((T * SR).astype(int), S["n"] - 1)]; z = np.load(os.path.join(FILM, "sim", "motion.npz")); cols = {}
def col(name, a, scale): cols[name] = dict(scale=scale, data=np.round(np.asarray(a, float) / scale).astype(int).tolist())
col("s", at(run["s"]), .001); col("d", at(run["d"]), .001); col("x", at(run["x"]), .001); col("y", at(run["y"]), .001); col("z", at(run["zb"]), .001); col("yaw", at(np.unwrap(run["yaw"])), 1e-4); col("vx", at(np.gradient(run["x"], tr)), .01); col("vy", at(np.gradient(run["y"], tr)), .01)
col("ax", at(run["ax"]), .01); col("ay", at(run["ay"]), .01); col("az", at(run["acz"]), .01); col("slide", at(run["slide"]), 1e-4); col("rpm", fine(rpm), 1); col("throttle", fine(S["thr"]), .01); col("boost", np.minimum(fine(S["boost"]) / .92, 1), .01); col("gear", fine(S["gear"]), 1); col("clutch", fine(S["clutch"]), .01); col("limiter", fine(S["rpm"]) > E.LIMIT - 130, 1)
col("rain", at(z["rain"], z["t"]), .01); p = np.mod(T, wiper.PERIOD); col("wiper", np.where(p < 2 * wiper.STROKE, p / (2 * wiper.STROKE), 0), .001)
for i, q in enumerate(W): col(f"load{i}", at(q["load"] * 2673), 10); col(f"water{i}", at(q["water"]), 1e-4); col(f"dirt{i}", at(q["dirt"]), .01)
ev = [(s - .056 if b > a else s - .160, "shiftUp" if b > a else "shiftDown", .8, 0, -1) for s, a, b in S["shifts"]] + [(x, "splash", (a / 1.25) ** 1.25, 1 if w % 2 else -1, int(w)) for x, w, a in splash] + [(x, "land", (min(a / 4, 1.3) - .35) / .9, 0, -1) for x, a in land]; ev.sort()
json.dump(dict(hz=HZ, rows=len(T), columns=cols, events=[[round(float(a), 4), b, round(float(c), 3), d, e] for a, b, c, d, e in ev]), open(OUT, "w"), separators=(",", ":"))
print(f"{os.path.relpath(OUT)}: {len(T)} states, {len(ev)} events, {os.path.getsize(OUT) / 1024:.0f} KB")

if len(sys.argv) > 2:
    out = {}
    for k in ("rear", "front", "side", "wheel", "drone", "hairpin", "jump", "final"):
        fn = os.path.join(FILM, "sim", f"cam_{k}.npz")
        if not os.path.exists(fn): continue
        q = np.load(fn); M = np.asarray(q["cam"], float); out[k] = dict(t0=float(q["t0"]), hz=30, m=np.round(M.transpose(0, 2, 1).reshape(len(M), 16), 5).tolist())
    os.makedirs(os.path.dirname(os.path.abspath(sys.argv[2])), exist_ok=True); json.dump(out, open(sys.argv[2], "w")); print({k: (round(v["t0"], 2), len(v["m"])) for k, v in out.items()})
