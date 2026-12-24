"""The recorded sounds of crashes in one file: Opus, one sound behind the other, and a table of where each of them lies.

    python pipeline/audio/clips.py FOLDER [public/assets/audio/crash.pack] [rate=80]        plain Python with numpy, needs ffmpeg with libopus, a few seconds

FOLDER holds WAV files, 48 kHz, mono, 16 bit: <name>_<k>.wav, k = version of the same sound, <name> as in src/audio/crash.ts; names that begin with loop_ have to run round without a seam.
Where the sounds come from: docs/sounds.md. Meta of the pack: `mark` = sample at which a click lies (decoders may put silence in front, src/audio/clips.ts looks for the click), `at` = name -> [first sample, number of samples] per version."""
import os, re, subprocess, sys, wave
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "lib"))
import numpy as np
from pack import write_pack

args = [a for a in sys.argv[1:] if "=" not in a]; opts = dict(a.split("=") for a in sys.argv[1:] if "=" in a); SRC = args[0]; OUT = args[1] if len(args) > 1 else os.path.join(HERE, "..", "..", "public", "assets", "audio", "crash.pack")
SR, MARK, GAP, WRAP, RATE = 48000, 4800, 1920, 2400, int(opts.get("rate", 80))


def read(f):
    w = wave.open(os.path.join(SRC, f)); assert (w.getnchannels(), w.getframerate(), w.getsampwidth()) == (1, SR, 2), f; return np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(np.float32) / 32768


def trim(x):
    """Without the silence behind it, with a soft end."""
    e = np.maximum.accumulate(np.abs(x[::-1]))[::-1]; n = min(len(x), int(np.argmax(e < np.abs(x).max() * 1e-3)) + 480 if e[-1] < np.abs(x).max() * 1e-3 else len(x)); x = x[:n].copy(); x[-240:] *= np.linspace(1, 0, 240) ** 2; return x


names = {}
for f in sorted(os.listdir(SRC)):
    if m := re.fullmatch(r"(\w+?)_(\d+)\.wav", f): names.setdefault(m[1], []).append((int(m[2]), f))
click = np.zeros(2 * MARK, np.float32); click[MARK - 24:MARK + 25] = .9 * np.hanning(49); tape, at, n, clips = [click], {}, 2 * MARK, []
for name, files in names.items():
    at[name] = []
    for _, f in sorted(files):
        x = read(f)
        if name.startswith("loop_"): tape += [x[-WRAP:], x, x[:WRAP], np.zeros(GAP, np.float32)]; at[name].append([n + WRAP, len(x)]); n += len(x) + 2 * WRAP + GAP     # what lies beside a loop is its other end, so the codec sees no seam
        else: x = trim(x); tape += [x, np.zeros(GAP, np.float32)]; at[name].append([n, len(x)]); n += len(x) + GAP
        clips.append((f, x, at[name][-1][0]))
tape = np.concatenate(tape); assert len(tape) == n; run = lambda a, b: subprocess.run(["ffmpeg", "-v", "error", *a], input=b, stdout=subprocess.PIPE, check=True).stdout; raw = ["-f", "f32le", "-ar", str(SR), "-ac", "1"]
ogg = run([*raw, "-i", "-", "-c:a", "libopus", "-b:a", f"{RATE}k", "-vbr", "on", "-compression_level", "10", "-application", "audio", "-map_metadata", "-1", "-f", "ogg", "-"], tape.astype("<f4").tobytes())
back = np.frombuffer(run(["-i", "-", *raw, "-"], ogg), "<f4"); off = int(np.argmax(np.abs(back[:3 * MARK]))) - MARK; size = write_pack(OUT, dict(mark=MARK, at=at), dict(ogg=np.frombuffer(ogg, np.uint8)))
snr = sorted((10 * np.log10((x ** 2).sum() / (((back[s + off:s + off + len(x)] - x) ** 2).sum() + 1e-9)), f) for f, x, s in clips); print(f"{len(names)} sounds, {len(clips)} versions, {n / SR:.1f} s, {size / 1e6:.2f} MB | shifted by the codec: {off} samples | fidelity: worst {snr[0][0]:.1f} dB ({snr[0][1]}), median {snr[len(snr) // 2][0]:.1f} dB")
