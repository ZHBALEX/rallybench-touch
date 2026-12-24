"""Everything the live sound needs from the film's own sound code: impulse responses, struck bodies, colours of noise and the balance of the mix.

    FILM_DIR=... python pipeline/audio/bake.py [public/assets/audio/audio.pack]        plain Python with numpy and scipy, about one minute

The film synthesised its sound offline (sound*.py, no samples). The game does the same thing live in src/audio/, with the same formulas. What does not change while driving is computed here,
with the functions of the film:
  ir_*     impulse responses: exhaust runners, pipe, tail; for every place in the cabin the way through the sheet metal to the microphone beside the driver (left, right)
  k_*      short sounds of single events: stones, dampers, drops, clicks, impacts. Each is a small stack of variations [variants, samples], 16 bit, scale in meta
  colours  spectra of all noises (tyres, wind, water, rubber ...) as curves; the game makes seamless loops of noise from them
  gains    the balance of the film: every part was set by its measured loudness over the whole run, these are the resulting factors
"""
import os, sys, time
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); FILM = os.environ["FILM_DIR"]
sys.path.insert(0, os.path.join(FILM, "assets")); sys.path.insert(0, os.path.join(HERE, "..", "lib"))
import numpy as np
from sound_dsp import *
import sound as SD, sound_engine as E, sound_road as D, sound_space as P, sound_meter as M
from pack import write_pack

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "..", "..", "public", "assets", "audio", "audio.pack")
arrays, meta, G = {}, {}, {}


# ---------------------------------------------------------------- helpers
def trim(h, keep=-56, most=8192, step=128):
    """Cuts an impulse response where what is left is 'keep' dB below the whole, in steps of the block size, with a soft end."""
    h = np.atleast_2d(np.asarray(h, float).T).T; e = np.cumsum((h[::-1] ** 2).sum(1))[::-1]; n = int(np.argmax(e < e[0] * 10 ** (keep / 10))) or len(h); n = min(int(np.ceil(n / step) * step), most, len(h)); h = h[:n].copy(); k = n // 6; h[-k:] *= (.5 + .5 * np.cos(np.pi * np.arange(k) / k))[:, None]; return h


def add_ir(name, h, **kw): h = trim(h, **{"keep": -48, "step": 256, **kw}); arrays["ir_" + name] = np.ascontiguousarray(h.T).astype(np.float32); return h
def add_kernels(name, K):
    """Stack of short sounds, 16 bit; the scale goes into meta."""
    n = max(len(k) for k in K); A = np.zeros((len(K), n)); [A.__setitem__((i, slice(0, len(k))), k) for i, k in enumerate(K)]; s = float(np.abs(A).max()); arrays["k_" + name] = np.round(A / s * 32767).astype(np.int16); meta.setdefault("kernels", {})[name] = dict(scale=s, count=len(K), length=n)


F_COL = np.geomspace(16, 23000, 256); NIMP = 1 << 17
def colour(name, *parts, unit=False):
    """Spectrum of a noise that is a sum of independent parts; each part is a chain of the film's filters applied to white noise of variance 1. unit = bring the noise to variance 1."""
    x = np.zeros(NIMP); x[NIMP // 2] = 1; f = np.fft.rfftfreq(NIMP, 1 / SR); p = 0; e = 0                    # in the middle: pink noise is a filter that looks both ways
    for q in parts: h = q(x); e += (h ** 2).sum(); p = p + np.interp(F_COL, f, np.abs(np.fft.rfft(h)) ** 2)
    meta.setdefault("colours", {})[name] = len(COL); COL.append(np.sqrt(p / (e if unit else 1)))
COL = []
def pinkish(x):
    """The film's pink noise as a filter: 1/f power, flat below 20 Hz, variance 1."""
    m = len(x); f = np.fft.rfftfreq(m, 1 / SR); g = 1 / np.sqrt(np.maximum(f, 20.0)); g = g / np.sqrt((g ** 2).sum() * 2 / m); return np.fft.irfft(np.fft.rfft(x) * g, m)


def gain(name, before, after): G[name] = float(np.sqrt(np.sum(np.square(after)) / np.sum(np.square(before)))); return after


# ---------------------------------------------------------------- the film's run: dry sources and their balance in the cabin (sound.inside) and outside (sound.outside)
t0 = time.time(); run = SD.load_run(); S, X, W = SD.sources(run); print(f"film sources {time.time() - t0:.0f} s"); f = lambda x, c: conv(x, curve_fir(c))
room = {k: cabin_ir(np.random.default_rng(51 + i), SD.SIZE, p, SD.MIC) for i, (k, p) in enumerate(SD.SPOT.items())}; put = lambda x, k: conv(x, room[k]); at, level = SD.at, SD.level; n = S["n"]
r = np.random.default_rng(51); ld, rpm = S["load"], S["rpm"]; ph = 2 * np.pi * S["cycle"] + .5 * slow(n, r, 18); shake = (.9 * np.sin(2 * ph + .4) + .8 * np.sin(4 * ph + 1.9) + .35 * np.sin(ph) + .25 * np.sin(3 * ph + 2)) * (.45 + .55 * ld) * (rpm / 7000) ** 2 * (1 + .35 * slow(n, r, 11))
SHAKE = dict(f=(74, 93, 116, 141, 178, 226, 281), tau=(.030, .026, .022, .018, .015, .012, .010), a=(.8, 1, 1, .8, .7, .6, .45)); shaken = conv(shake, modes(SHAKE["f"], SHAKE["tau"], SHAKE["a"], .30))
raw = gain("tail", X["tail"], at(X["tail"], 0)); tin = bp(np.tanh(2.6 * bp(raw, 420, 3800, 1)), 700, 6500, 1); a, b, c, d, e, q, w = f(raw, SD.T_TAIL), tin, f(X["floor"], SD.T_FLOOR), shaken, f(X["intake"], SD.T_BAY), f(X["clatter"], SD.T_BAY), f(X["gate"], SD.T_BAY)
eng = put(gain("tailWay", a, at(a, 0)) + gain("tin", b, at(b, -11)), "tail") + put(gain("pipe", c, at(c, -14)), "floor") + put(gain("shake", d, at(d, -17)), "engine") + put(gain("intake", e, at(e, -11)), "engine") + put(gain("clatter", q, at(q, -14)), "engine") + put(gain("gate", w, at(w, -15, 97)), "engine")
x1 = gain("engineIn", eng, level(eng, -12.5, 92)); x2 = compress(x1, -28, 2.6, .012, .10, 8); Gx = dict(engine=gain("engineOut", x2, level(x2, -12.5, 92)))
a, b = put(X["whistle"], "engine"), put(f(X["flutter"], SD.T_BAY), "engine"); Gx["turbo"] = gain("whistle", a, level(a, -38, 95)) + gain("flutter", b, level(b, -25, 98)); a = put(X["gear"], "box"); Gx["gears"] = gain("gear", a, level(a, -20.5, 92))
ty = 0
for i, (h, ro, hu) in enumerate(X["film"]):
    l, m = ("fl", "fr") if i == 0 else ("rl", "rr"); a, b, c = f(ro, SD.T_FLOOR), f(hu, SD.T_BAY), f(h, SD.T_BAY); q = gain(f"roar{i}", a, at(a, 0)) + gain(f"hum{i}", b, at(b, -15)) + gain(f"hiss{i}", c, at(c, -7)); ty = ty + put(q, l) + put(np.concatenate([np.zeros(330), q[:-330]]), m)
a = hpf(ty, 52, 2); Gx["tyres"] = gain("tyres", a, level(a, -26)); wa = sum(put(th + f(sp, SD.T_BAY) * .9, ("fl", "fr", "rl", "rr")[i]) for i, (th, sp) in enumerate(X["pools"])); a = shelf(wa, 1500, 2); Gx["water"] = gain("water", a, level(a, -15.5, 99))
a = sum(put(x * (1 if i < 2 else .8), ("fl", "fr", "rl", "rr")[i]) for i, x in enumerate(X["stones"])); Gx["stones"] = gain("stones", a, level(a, -26, 97)); a, b = put(hpf(X["drum"], 40, 2), "floor"), put(X["knock"], "floor"); Gx["ride"] = gain("drum", a, level(a, -33, 96)) + gain("knock", b, level(b, -23.5, 98)) + put(X["land"] * db(-6), "floor"); G["land"] = float(db(-6))
a = put(X["trim"], "belt"); Gx["trim"] = gain("trim", a, level(a, -27.5, 98)); a = np.stack([X["wind"], D.wind(S, 40)], 1) + .5 * D.wind(S, 41)[:, None]; Gx["wind"] = gain("wind", a, level(a, -33)); a = put(f(X["scrub"], SD.T_BAY), "floor"); Gx["scrub"] = gain("scrub", a, level(a, -28, 97))
a, b = put(X["roof"], "roof"), put(X["glass"], "glass"); Gx["rain"] = gain("roof", a, level(a, -36)) + gain("glass", b, level(b, -37)); a, b, c = put(X["rub"], "glass"), put(X["tick"], "glass"), put(X["motor"], "glass"); Gx["wiper"] = gain("rub", a, level(a, -30)) + gain("tick", b, level(b, -30, 95)) + gain("motor", c, level(c, -46))
ref = SD.inside(S, X); worst = max(float(np.abs(Gx[k] - ref[k]).max()) for k in ref); print("balance of the cabin rebuilt, largest difference to the film", worst); assert worst < 1e-9 and set(ref) == set(Gx)
# outside, seen from one metre
O = {}; a = level(X["tail"], -12, 92); gain("oTailIn", X["tail"], a); b = compress(a, -27, 2.0, .012, .12, 8); gain("oTailOut", b, level(b, -12, 92))
for k, l, p in (("intake", -22, 92), ("clatter", -23, 92), ("whistle", -40, 95), ("flutter", -28, 98), ("gate", -27, 97), ("gear", -31, 92), ("knock", -34, 98)): gain("o" + k.capitalize(), X[k], level(X[k], l, p))
for i in (0, 1):
    h, ro, hu = X["film"][i]; a, b, c = at(ro, 0), at(hu, -17), at(h, -4 if i == 0 else -2); m = gain("tmp", a + b + c, level(a + b + c, -27.5)); k = G.pop("tmp"); gain(f"oRoar{i}", ro, a * k); gain(f"oHum{i}", hu, b * k); gain(f"oHiss{i}", h, c * k)
    a = X["pools"][2 * i][0] + X["pools"][2 * i][1] + X["pools"][2 * i + 1][0] + X["pools"][2 * i + 1][1]; gain(f"oWater{i}", a, level(a, -27, 99)); a = X["stones"][2 * i] + X["stones"][2 * i + 1]; gain(f"oStones{i}", a, level(a, -38, 97)); gain(f"oScrub{i}", X["scrub"], level(X["scrub"], -36, 97))
G["oLand"] = float(db(-11))

# rain: the film sets the drops to variance 1 before it adds the fine hiss
r = np.random.default_rng(37); rq = np.interp(S["tr"], *(lambda z: (z["t"], z["rain"]))(np.load(os.path.join(FILM, "sim", "motion.npz")))); white(n, r)
for name, rate, lo, hi, tau in (("roofDrop", 520, 250, 1300, .0060), ("glassDrop", 900 * (.4 + .6 * run["v"] / 28), 1500, 7000, .0016)): m = r.poisson(rq * rate / 240); i = np.repeat(np.arange(len(S["tr"])), m); G[name] = float(1 / hits(n, S["tr"][i] + r.uniform(0, 1 / 240, len(i)), r.lognormal(0, .7, len(i)), [D.drop(r, lo, hi, tau) for _ in range(40)], r).std())
# repair patches of the road, one bit per 25 cm x 12.5 cm: the tyres knock on their edges where the picture shows them
ps, pd = np.meshgrid(np.arange(0, 1604, .25), -2.5 + .125 * (np.arange(40) + .5), indexing="ij"); arrays["patch"] = np.packbits(P.R.patch_sd(ps.ravel(), pd.ravel()).reshape(ps.shape) < 0, axis=1, bitorder="little")

# ---------------------------------------------------------------- impulse responses
H, Gt, Mf = E.pipes(); L = 2048; cut = trim(np.stack([h[:L] for h in H], 1), keep=-50, step=256); arrays["ir_runner"] = cut.T.astype(np.float32); add_ir("tail", Gt, keep=-50, step=256)
col, flow = None, None
# reference level of the pressure in the collector: 99.5 % point at full load, as in the film
r = np.random.default_rng(22); F_, cyc = S["fire"], S["cycle"]; A = np.concatenate([[0], F_["a"] * (.13 + .87 * F_["fuel"] * (.42 + .58 * F_["load"]))]); Dd = np.concatenate([[0], F_["a"] * (.35 + .65 * F_["load"])]); J = np.concatenate([[0], F_["late"]]); w1 = 25 - 7 * ld; col = np.zeros(n)
for c in range(5):
    x = cyc * 5 - c; e = np.floor(x / 5).astype(np.int64); k = np.clip(e * 5 + c, 0, len(A) - 1); th = (x / 5 - e) * 720 - J[k]; u = np.maximum(th, 0) / w1; col += conv(A[k] * u * u * np.exp(2 * (1 - np.minimum(u, 60))) + .20 * Dd[k] * np.where((th > 25) & (th < 265), np.sin(np.pi * np.clip((th - 25) / 240, 0, 1)) ** 2, 0), H[E.ORDER[c]])
col = hpf(col, 18, 1); G["collector"] = float(1 / np.percentile(np.abs(col[ld > .9]), 99.5)); p = np.zeros(n)
for c in range(5): th = ((cyc - c / 5 + .5) % 1) * 720; p += E.TRIM[E.ORDER[c]] * np.where(th < 230, np.sin(np.pi * np.clip(th / 230, 0, 1)) ** 2, 0)
G["intakePulse"] = float(1 / rms(hpf(p, 30, 1)))
T = {k: curve_fir(getattr(SD, k)) for k in ("T_TAIL", "T_BAY", "T_FLOOR")}; full = lambda *hs: __import__("functools").reduce(lambda a, b: np.stack([np.convolve(a, b[:, c]) for c in (0, 1)], 1) if b.ndim == 2 else np.convolve(a, b), hs); imp = np.zeros(4096); imp[0] = 1
add_ir("in_tail", full(Gt, T["T_TAIL"], room["tail"]) * (G["tail"] * G["tailWay"] * G["engineIn"])); add_ir("in_pipe", full(Mf, T["T_FLOOR"], room["floor"]) * (G["pipe"] * G["engineIn"])); add_ir("in_tin", full(bp(imp, 700, 6500, 1), room["tail"]) * (G["tin"] * G["engineIn"])); add_ir("in_bay", full(T["T_BAY"], room["engine"]) * G["engineIn"]); add_ir("tinPre", full(Gt, bp(imp, 420, 3800, 1)) * (G["tail"] * 2.6), keep=-44)
for k in ("engine", "box", "floor", "fl", "fr", "rl", "rr", "roof", "glass", "belt"): add_ir("at_" + k, room[k], keep=-42)
wood = [forest_ir(np.random.default_rng(50 + i), near=2 + 3 * op, rt=.95 - .15 * op, dur=1.5, open_=op, slaps=((.12 + .25 * s, .35 * op),)) for i, (op, s) in enumerate(((.12, .4), (.75, .5)))]
for i, h in enumerate(wood): h = trim(h, keep=-48, most=61440, step=1024); s = float(np.abs(h).max()); arrays[f"wood{i}"] = np.round(h.T / s * 32767).astype(np.int16); meta.setdefault("wood", []).append(dict(scale=s))
s_ = np.arange(0, 1610, 10.0); arrays["open"] = P.R.openness(s_).astype(np.float32); meta["openStep"] = 10.0                                  # how open the wood is along the stage: colours the echo
bay = np.abs(np.fft.rfft(T["T_BAY"], 1 << 16)); fr = np.fft.rfftfreq(1 << 16, 1 / SR); meta["shake"] = dict(f=SHAKE["f"], tau=SHAKE["tau"], a=[float(a / np.interp(f_, fr, bay)) for a, f_ in zip(SHAKE["a"], SHAKE["f"])])       # the shaking of the block does not pass the sheet metal: take that curve out again
bayAt = lambda q: float(np.interp(q, fr, bay)); meta["humWay"] = [bayAt(v) for v in (521, 1042, 1563)]

# ---------------------------------------------------------------- colours of noise. "in" = heard in the cabin, with the way through the sheet metal
way = lambda k: (lambda x: conv(x, T[k])); bay_, floor_ = way("T_BAY"), way("T_FLOOR"); hp52 = lambda x: hpf(x, 52, 2); HISS = lambda x: bp(x, 1500, 9500, 1) + .5 * bp(x, 700, 1500, 1); ROAR = lambda x: (lambda y: bp(y, 55, 260, 1) * 1.5 + peq(bp(y, 260, 1300, 1), 850, 1.2, 5))(pinkish(x)); CAV = lambda q: (lambda x: .35 * 9 * reson(pinkish(x), q, .022)); wet_ = lambda x: shelf(bay_(x), 1500, 2) * .9
colour("hiss", HISS); colour("hiss_in", lambda x: hp52(bay_(HISS(x)))); colour("roar", ROAR); colour("roar_in", lambda x: hp52(floor_(ROAR(x))))
for i, q in enumerate((212, 226)): colour(f"cav{i}", CAV(q)); colour(f"cav{i}_in", lambda x, q=q: hp52(floor_(CAV(q)(x))))
for i, (a, b, g) in enumerate(((170, 700, .70), (700, 2600, 1.0), (2600, 11500, 1.5))): colour(f"wash{i}", lambda x: g * bp(x, a, b, 1)); colour(f"wash{i}_in", lambda x: wet_(g * bp(x, a, b, 1)))
SCRUB = (lambda x: bp(x, 300, 1200, 1), lambda x: .5 * bp(x, 1200, 5200, 1), lambda x: .5 * bp(x, 720, 1050, 1)); colour("scrub", *SCRUB); colour("scrub_in", *[lambda x, q=q: bay_(q(x)) for q in SCRUB])
colour("wind", lambda x: .9 * lp(pinkish(x), 260, 1), lambda x: .22 * bp(x, 450, 2600, 1)); colour("rub0", lambda x: .8 * bp(x, 260, 900, 1)); colour("rub1", lambda x: bp(x, 900, 2600, 1)); colour("rub2", lambda x: .5 * bp(x, 2600, 8500, 1)); colour("motor", lambda x: bp(x, 130, 480, 1)); colour("roofFine", lambda x: bp(x, 500, 5000, 1), unit=True); colour("glassFine", lambda x: bp(x, 900, 9000, 1), unit=True)
colour("drum", lambda x: hpf(bp(x, 45, 260, 1), 40, 2)); colour("tremble", lambda x: hpf(lp(lp(hpf(x, 12, 2), 24, 2), 36, 2), 40, 2) * 46.56); colour("bay", bay_); colour("jet", lambda x: bp(x, 600, 9000, 1)); colour("air", lambda x: bp(x, 4200, 11500)); colour("gate", lambda x: bp(x, 600, 4200, 1)); colour("gearRub", lambda x: bp(x, 900, 5200, 1)); colour("gearRattle", lambda x: bp(x, 1300, 4200, 1))
FLUT = lambda x: bp(x, 480, 1700, 1) + .75 * bp(x, 1700, 3600, 1) + .30 * bp(x, 3600, 8000, 1); colour("flutter", FLUT); colour("flutter_in", lambda x: bay_(FLUT(x)))
colour("leaf", lambda x: bp(x, 1100, 8200, 1), lambda x: .35 * bp(x, 420, 1300, 1)); colour("breeze", lambda x: bp(pinkish(x), 90, 420, 1))
# not in the film: metal along wood or stone, soft ground under a wheel
colour("scrape", lambda x: .8 * bp(x, 500, 2600, 1), lambda x: .9 * reson(x, 1130, .0016) * 3, lambda x: .8 * reson(x, 1910, .0012) * 3, lambda x: .5 * reson(x, 3150, .0009) * 3, lambda x: .35 * bp(x, 2600, 9000, 1), lambda x: .7 * bp(x, 120, 420, 1)); colour("mud", lambda x: 1.6 * bp(pinkish(x), 60, 330, 1), lambda x: .30 * bp(x, 500, 2400, 1)); colour("grass", lambda x: bp(x, 1700, 7500, 1))
arrays["colours"] = np.stack(COL).astype(np.float32); meta["colourHz"] = [float(F_COL[0]), float(F_COL[-1])]

# ---------------------------------------------------------------- struck things, formulas of the film (sound_engine.py, sound_road.py, sound_space.py)
r = np.random.default_rng(24); add_kernels("clatter", [modes((780, 1130, 1640, 2210, 2900, 3850, 5200), (.0042, .0036, .0030, .0024, .0019, .0014, .0009), (.9, 1, .9, .8, .6, .45, .3), .03, r, .06) for _ in range(5)]); add_kernels("valve", [modes((2600, 3700, 5100, 6900), (.0012, .0010, .0008, .0005), (.6, .9, .7, .5), .012, r, .1) for _ in range(6)])
def bang(r): w = int((.0011 + .0009 * r.random()) * SR); q = np.sin(np.pi * np.arange(w) / w) ** 1.5; m = int(.06 * SR); e = np.exp(-np.arange(m) / SR / (.007 + .008 * r.random())); b = np.zeros(m); b[:w] = q; b -= .38 * np.exp(-np.arange(m) / SR / .0035) * (np.arange(m) > w * .6); return b + .22 * bp(r.standard_normal(m), 90, 2600) * e
r = np.random.default_rng(22); add_kernels("bang", [bang(r) for _ in range(14)])
def stone(r): f0 = np.exp(r.uniform(np.log(260), np.log(1900))); k = 9; fs = f0 * np.sort(np.concatenate([[1], 1 + r.uniform(.3, 9, k - 1)])); m = int(.030 * SR); u = np.arange(m) / SR; h = modes(fs.clip(80, 12000), np.minimum(.0042, 2.6 / fs) * r.uniform(.7, 1.3, k), r.uniform(.3, 1, k) / np.sqrt(np.arange(1, k + 1)), .030, r) * .7; h += bp(r.standard_normal(m + 200), 500, 7500, 1)[200:] * np.exp(-u / .0014) * 1.6; h[:3] *= (.3, .6, .9); return h[:m]
r = np.random.default_rng(34); add_kernels("stone", [stone(r) for _ in range(24)])
def knock(r): m = int(.11 * SR); u = np.arange(m) / SR; return (modes(np.exp(r.uniform(np.log(60), np.log(900), 9)), r.uniform(.004, .009, 9), r.uniform(.3, .8, 9), .11, r)[:m] * .5 + lp(r.standard_normal(m + 300), 190, 1)[300:] * 3.6 * np.exp(-u / .017) + bp(r.standard_normal(m + 300), 190, 900, 1)[300:] * 1.7 * np.exp(-u / .009) + bp(r.standard_normal(m + 300), 900, 3600, 1)[300:] * .34 * np.exp(-u / .004)) * sst(0, .0022, u)
r = np.random.default_rng(35); add_kernels("knock", [knock(r) for _ in range(12)])
def land(r): m = int(.6 * SR); u = np.arange(m) / SR; return np.sin(2 * np.pi * np.cumsum(30 * np.exp(-u / .03) + 41) / SR) * np.exp(-u / .075) * 1.5 + lp(r.standard_normal(m), 160, 1) * np.exp(-u / .070) * 7 + bp(r.standard_normal(m), 160, 1100, 1) * np.exp(-u / .032) * 1.9 + bp(r.standard_normal(m), 1100, 5200, 1) * np.exp(-u / .014) * .8
add_kernels("land", [land(r)[:int(.42 * SR)] for _ in range(3)])
def thump(r): m = int(.32 * SR); u = np.arange(m) / SR; b = lp(r.standard_normal(m), 130, 1) * 5.5 * np.exp(-u / .045) + .8 * np.sin(2 * np.pi * (66 * u + 1.6 * np.exp(-u / .02))) * np.exp(-u / .040) + bp(r.standard_normal(m), 200, 900, 1) * 1.2 * np.exp(-u / .022); return shelf(b * sst(0, .002, u), 1500, 2)
r = np.random.default_rng(31); add_kernels("thump", [thump(r) for _ in range(6)]); add_kernels("patter", [modes(np.exp(r.uniform(np.log(700), np.log(6500), 6)), np.full(6, .0011), r.uniform(.4, 1, 6), .010, r) for _ in range(5)])
r = np.random.default_rng(37); add_kernels("dropRoof", [D.drop(r, 250, 1300, .0060) for _ in range(40)]); add_kernels("dropGlass", [D.drop(r, 1500, 7000, .0016) for _ in range(40)])
mk = lambda r, fs, tau, lo, hi, nz: (lambda m: modes(np.array(fs) * r.uniform(.85, 1.2), np.array(tau) * r.uniform(.7, 1.3), r.uniform(.4, 1, len(fs)), .03, r, .05)[:m] * .55 + bp(r.standard_normal(m + 200), lo, hi, 1)[200:] * np.exp(-np.arange(m) / SR / nz))(int(.03 * SR))
r = np.random.default_rng(36); add_kernels("metal", [mk(r, (1730, 2480, 3390, 4310, 5600, 7100, 8800), (.0040, .0036, .0030, .0026, .0020, .0016, .0012), 1800, 9000, .0016) for _ in range(10)]); add_kernels("card", [mk(r, (330, 520, 810, 1270, 1900), (.0050, .0042, .0032, .0022, .0014), 300, 2600, .0026) for _ in range(10)])
def flip(r): k = int(.06 * SR); u = np.arange(k) / SR; return bp(r.standard_normal(k + 300), 130, 700, 1)[300:] * np.exp(-u / .009) * 1.5 + bp(r.standard_normal(k + 300), 900, 4800, 1)[300:] * np.exp(-u / .0035) * 1.1 + bp(r.standard_normal(k + 300), 1200, 3000, 1)[300:] * np.exp(-((u - .024) / .004) ** 2) * .45
r = np.random.default_rng(38); add_kernels("flip", [flip(r) for _ in range(6)])
def pool(r): m = int(.055 * SR); u = np.arange(m) / SR; q = r.uniform(650, 1700); e = sst(.006, .009, u) * np.exp(-np.maximum(u - .008, 0) / r.uniform(.005, .011)); return bp(r.standard_normal(m + 200), 1500, 6500, 1)[200:] * np.exp(-u / .0012) * .8 + np.sin(2 * np.pi * np.cumsum(q * (1 + 5 * np.maximum(u - .008, 0))) / SR) * e * .55
r = np.random.default_rng(71); add_kernels("moss", [D.drop(r, 250, 1500, .006) for _ in range(24)]); add_kernels("pool", [pool(r) for _ in range(24)])


# ---------------------------------------------------------------- not in the film: impacts and the gear change, made with the same tools
def burst(r, m, a, b, tau, o=1): u = np.arange(m) / SR; return bp(r.standard_normal(m + 400), a, b, o)[400:] * np.exp(-u / tau)
def hit(r):
    """The car against something that does not move: mass first, then the sheet metal folds, then things fall into place."""
    m = int(.46 * SR); u = np.arange(m) / SR; y = np.sin(2 * np.pi * np.cumsum(26 * np.exp(-u / .035) + 47) / SR) * np.exp(-u / .060) * 1.6 + lp(r.standard_normal(m + 400), 170, 1)[400:] * np.exp(-u / .050) * 7 + burst(r, m, 170, 900, .030) * 2.4
    y += modes(np.exp(r.uniform(np.log(140), np.log(1300), 14)), r.uniform(.008, .030, 14), r.uniform(.25, .8, 14), m / SR, r)[:m] * .7
    for _ in range(9):                                                                          # folding: short dry cracks, closer together at the start
        q = int(r.exponential(.045) * SR); k = int(.05 * SR); g = r.uniform(.4, 1.1) * np.exp(-q / SR / .12); z = (burst(r, k, 700, 5200, r.uniform(.002, .007)) * 1.5 + modes(np.exp(r.uniform(np.log(500), np.log(3800), 6)), r.uniform(.002, .007, 6), r.uniform(.3, .9, 6), k / SR, r)[:k] * .8) * g; j = min(k, m - q); y[q:q + j] += z[:max(j, 0)]
    return y * sst(0, .0015, u) * sst(0, .06, m / SR - u)
def snap(r):
    """A post or a rail that gives way: dry crack, a light knock on the panel."""
    m = int(.12 * SR); u = np.arange(m) / SR; return (burst(r, m, 900, 7000, .0022) * 2.2 + burst(r, m, 250, 1300, .010) * 1.6 + modes(np.exp(r.uniform(np.log(300), np.log(2600), 9)), r.uniform(.003, .010, 9), r.uniform(.3, .9, 9), m / SR, r)[:m] * .8 + lp(r.standard_normal(m + 400), 150, 1)[400:] * np.exp(-u / .018) * 3) * sst(0, .0006, u)
def shift(r):
    """Gear change of a sequential box: the dogs drop in (dull and hard), then the valve lets the air out of the cylinder."""
    m = int(.17 * SR); u = np.arange(m) / SR; y = burst(r, m, 140, 520, .011) * 2.0 + modes((410, 930, 1720, 2750, 4100), (.009, .006, .0045, .003, .002), (.8, 1, .8, .5, .35), m / SR, r, .08)[:m] * .9 + burst(r, m, 1200, 6000, .0022) * 1.2; k = int(.014 * SR); a = burst(r, m - k, 2400, 9500, 1.0); q = np.arange(m - k) / SR; y[k:] += a * sst(0, .004, q) * np.exp(-q / .026) * .55; return y * sst(0, .0005, u) * sst(0, .02, m / SR - u)
def lever(r):
    """Lever or handbrake: two small clicks and the thud of the hand."""
    m = int(.11 * SR); u = np.arange(m) / SR; y = np.zeros(m)
    for q, g in ((0, .7), (r.uniform(.028, .045), 1.0)): i = int(q * SR); k = m - i; y[i:] += (modes((620, 1480, 2360, 3900), (.006, .0035, .0025, .0014), (.7, 1, .7, .4), k / SR, r, .08)[:k] + burst(r, k, 180, 700, .007) * 1.6 + burst(r, k, 1500, 7000, .0012)) * g
    return y
r = np.random.default_rng(91); add_kernels("hit", [hit(r) for _ in range(5)]); add_kernels("snap", [snap(r) for _ in range(4)]); add_kernels("shift", [shift(r) for _ in range(5)]); add_kernels("lever", [lever(r) for _ in range(4)])

# ---------------------------------------------------------------- the master of the film: gain of the hero clip, gain after the glue compressor; ambience of the wood at -36 LUFS
import mix as MX
Z = {"in_" + g: sum(ref[k] for k in ks) for g, ks in SD.GROUPS.items()}; t_hero = float(np.load(os.path.join(FILM, "sim", "cam_hero.npz"))["t0"]); y = MX.cabin(Z, t_hero, 560 * 1600); G["masterIn"] = float(db(MX.LOUD["hero"] - np.percentile(M.lufs_of(M.blocks(y, .4, .1)[0]), 90))); G["masterOut"] = float(db(1.527))
g = P.forest(20 * SR); G["forest"] = float(db(-36 - M.integrated(g)))
meta.update(sampleRate=SR, gains=G, trimCyl=E.TRIM.tolist(), order=list(E.ORDER), limit=E.LIMIT); size = write_pack(OUT, meta, arrays, gz=True)
for k, a in arrays.items(): print(f"  {k:14s} {str(a.shape):16s} {a.dtype} {a.nbytes / 1024:8.0f} KB")
print("gains", {k: round(v, 4) for k, v in G.items()}); print(f"{os.path.relpath(OUT)}: {size / 1e6:.2f} MB, {time.time() - t0:.0f} s")
