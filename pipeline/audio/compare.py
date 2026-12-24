"""The live sound against the film's own (reference.py): loudness of every part, octave bands over time, orders of the engine, spectrograms one above the other.

    FILM_DIR=... BUILD_DIR=... python pipeline/audio/compare.py [parts] [cabin] [sources] [outside] [pictures=folder]

Reads BUILD_DIR/audio/ref/*.wav and BUILD_DIR/audio/live/*.wav (live.mjs, same names)."""
import json, os, sys
sys.dont_write_bytecode = True
FILM = os.environ["FILM_DIR"]; B = os.path.join(os.environ["BUILD_DIR"], "audio"); sys.path.insert(0, os.path.join(FILM, "assets"))
import numpy as np
from scipy.io import wavfile
from scipy.signal import stft
import sound_meter as M

SR = 48000; PARTS = "engine turbo gears tyres water stones ride trim wind scrub rain wiper".split(); OCT = (31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000); what = [a for a in sys.argv[1:] if "=" not in a] or ["parts", "cabin", "sources", "outside"]; opt = dict(a.split("=", 1) for a in sys.argv[1:] if "=" in a); PIC = opt.get("pictures", os.path.join(B, "pictures"))
def load(d, n): return wavfile.read(os.path.join(B, d, n + ".wav"))[1].astype(np.float64)
def pair(n, skip=0.0): a, b = load("ref", n), load("live", n); m = min(len(a), len(b)); k = int(skip * SR); return a[k:m], b[k:m]
def lufs(x, w=.2, h=.05): return M.lufs_of(M.blocks(x, w, h)[0])
def bands(x, n=4096, hop=2400):
    """Level per octave over time, dB: (bands, times)."""
    f, t, Z = stft(x.T, SR, nperseg=n, noverlap=n - hop, boundary=None, padded=False); P = (np.abs(Z) ** 2).mean(0) if x.ndim == 2 else np.abs(Z) ** 2; return np.stack([P[(f >= c / 2 ** .5) & (f < c * 2 ** .5)].sum(0) for c in OCT]), t + n / 2 / SR
def dbs(p): return 10 * np.log10(np.maximum(p, 1e-14))
row = lambda v, f="%6.1f": " ".join(f % q for q in v)

for group, names, text in (("parts", PARTS, "parts in the cabin"), ("sources", "tail bay gear front rear body".split(), "dry sources outside, one metre away")):
    if group not in what: continue
    print(f"\nloudness of the {text}, LUFS (200 ms): percentiles 10 50 90 98; then live - film per octave, dB (mean power)"); print("%-8s %-27s   %-27s   %s" % ("", "film", "live", row(OCT, "%6g")))
    for k in names:
        a, b = pair(group[:-1] + "_" + k, 1.0); p, q = (np.percentile(lufs(x), (10, 50, 90, 98)) for x in (a, b)); print("%-8s %s   %s   %s" % (k, row(p), row(q), row(dbs(bands(b)[0].mean(1)) - dbs(bands(a)[0].mean(1)))))

def picture(name, a, b, t0, title, marks=()):
    os.makedirs(PIC, exist_ok=True); T = len(a) / SR; F = M.Fig(title, 1700, "above the film, below the live version; same colours for the same level"); top = np.percentile(20 * np.log10(np.abs(stft(a.mean(1), SR, nperseg=4096)[2]) * np.sqrt(np.maximum(np.arange(2049) * SR / 4096, 50) / 1000)[:, None] + 1e-9), 99.9)
    F.spec(a, t0, 30, 16000, 380, "film, Hz (+3 dB per octave)", 4096, -75, top, marks); F.spec(b, t0, 30, 16000, 380, "live", 4096, -75, top, marks); (ta, la), (tb, lb) = M.curve(a, .2, .05), M.curve(b, .2, .05); F.plot([("film", ta + t0, la), ("live", tb + t0, lb)], -36, -6, 150, "loudness, LUFS (200 ms)", (-30, -24, -18, -12)); P, t = bands(a); Q, _ = bands(b); n = min(P.shape[1], Q.shape[1])
    F.plot([(f"{OCT[i]:g} Hz", t[:n] + t0, np.convolve(dbs(Q[i, :n]) - dbs(P[i, :n]), np.ones(9) / 9, "same")) for i in range(1, 9)], -15, 15, 190, "live - film per octave, dB (0.5 s)", (-12, -6, 0, 6, 12)); fn = F.save(os.path.join(PIC, name + ".png"), t0, t0 + T); print("picture", fn)

def compare(name, a, b): p, q = (np.percentile(lufs(x), (10, 50, 90, 98)) for x in (a, b)); P, Q = bands(a)[0], bands(b)[0]; n = min(P.shape[1], Q.shape[1]); d = dbs(Q[:, :n]) - dbs(P[:, :n]); print("%-10s %s   %s   %s   | %s" % (name, row(p), row(q), row(dbs(Q.mean(1)) - dbs(P.mean(1))), row(np.sqrt((d ** 2).mean(1)), "%4.1f")))
HEAD = "%-10s %-27s   %-27s   %s   | rms of the difference over time (50 ms)" % ("", "film, LUFS p10 50 90 98", "live", row(OCT, "%6g"))

def orders(a, b, t, rpm, f0=0.0):
    """Level of the orders of the engine (multiples of the crank speed) along the measured revs, and how exactly the strongest line lies where the revs say."""
    out = []
    for x in (a, b):
        n = 8192; f, tt, Z = stft(x.mean(1), SR, nperseg=n, noverlap=n - 1200, boundary=None, padded=False); A = np.abs(Z); r = np.interp(tt + n / 2 / SR * 0 + f0, t, rpm) / 60; e = []
        for o in (.5, 1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5, 7.5, 10): k = o * r / f[1]; i = np.clip(np.round(k).astype(int), 2, len(f) - 3); e.append(dbs(np.mean(np.max([A[i + j, np.arange(len(tt))] for j in (-1, 0, 1)], 0) ** 2)))
        k = 2.5 * r / f[1]; w = np.arange(-14, 15); i = np.clip(np.round(k).astype(int)[:, None] + w, 0, len(f) - 1); q = A[i, np.arange(len(tt))[:, None]].argmax(1) - 14; steady = np.abs(np.gradient(r, tt)) < 4; out.append((e, float(np.median(np.abs(q[steady] * f[1])))))
    return out

if "cabin" in what:
    a, b = pair("cabin", .5); print("\nthe finished sound in the cabin, whole drive and main shot"); print(HEAD); compare("drive", a, b); i, j = int((2.037 - .5) * SR), int((2.037 + 18.667 - .5) * SR); compare("main shot", a[i:j], b[i:j]); z = np.load(os.path.join(FILM, "sim", "snd_stems.npz"))
    (ea, qa), (eb, qb) = orders(a, b, z["c_t"], z["c_rpm"], .5); print("orders      " + row((.5, 1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5, 7.5, 10), "%6g")); print("film, dB    " + row(ea)); print("live, dB    " + row(eb)); print("live - film " + row(np.array(eb) - np.array(ea))); print(f"strongest line near order 2.5: film {qa:.1f} Hz, live {qb:.1f} Hz from where the revs put it (one bin = {SR / 8192:.1f} Hz)")
    for n, (u, v) in dict(cabin_a=(2.04, 11.4), cabin_b=(11.4, 20.7), cabin_c=(20.7, 38), cabin_d=(38, 57)).items(): i, j = int((u - .5) * SR), int((v - .5) * SR); picture(n, a[i:j], b[i:j], u, f"cabin, {u:g} to {v:g} s of the drive")

if "outside" in what:
    info = json.load(open(os.path.join(B, "ref", "shots.json"))); print("\ncameras beside the road"); print(HEAD)
    for k, q in info.items(): a, b = pair("out_" + k); compare(k, a, b); picture("out_" + k, a, b, q["t0"], f"{k}: {q['metres']} m from the camera")
