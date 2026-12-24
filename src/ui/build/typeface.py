"""Builds the typeface of the interface and embeds it in a style sheet, so that the loading screen has its letters without another request.
    python src/ui/build/typeface.py src/ui/typeface.css [folder for .ttf files]
glyphs.py draws, this file spaces, kerns and writes TrueType / WOFF (only the Python library and numpy are needed)."""
import base64, math, os, struct, sys, zlib
import numpy as np
sys.dont_write_bytecode = True
from glyphs import ASC, CAP, DESC, DIGIT, KY, XH, make
from outline import PI, at, flat, flip

FAMILY, CUTS = "Trollvei", {500: 94, 700: 118}                                                          # weight in CSS: width of a stem
UPM, UP, DOWN = 2000, 950, 250                                                                          # line box: UP - DOWN = height of the capitals, so that capitals and figures stand exactly in the middle of a line
STEP = 10; ROWS = np.arange(DESC + 5, ASC, STEP)


# ------------------------------------------------------------------ kerning
def profile(contours):
    """Leftmost and rightmost ink on every row, nan where there is none."""
    lo, hi = np.full(len(ROWS), np.nan), np.full(len(ROWS), np.nan)
    for c in contours:
        p = np.array(flat(c, PI / 45)) * (1, KY); q = np.roll(p, -1, 0)
        for i, y in enumerate(ROWS):
            m = (p[:, 1] <= y) != (q[:, 1] <= y)
            if m.any(): x = p[m, 0] + (y - p[m, 1]) / (q[m, 1] - p[m, 1]) * (q[m, 0] - p[m, 0]); lo[i], hi[i] = np.nanmin([lo[i], x.min()]), np.nanmax([hi[i], x.max()])
    return lo, hi


def kerning(G, limit=215, share=.8, near=46):
    """Moves pairs until the white between them is about as large as between n and n (small letters) or H and H (capitals)."""
    prof = {c: profile(g[1]) for c, g in G.items() if g[1]}; top = lambda c: np.nanmax(np.where(np.isnan(prof[c][0]), np.nan, ROWS)); ink = {c: ~np.isnan(prof[c][0]) for c in prof}

    def white(l, r):
        rows = (ROWS > 0) & (ROWS < min(top(l), top(r), CAP)); gap = G[l][0] - prof[l][1] + prof[r][0]; return np.minimum(np.where(np.isnan(gap), limit, gap), limit)[rows].mean()

    def apart(l, r):
        """Distances between every row of the left and every row of the right letter: across, up or down."""
        a, b = np.where(ink[l])[0], np.where(ink[r])[0]; return (G[l][0] - prof[l][1][a])[:, None] + prof[r][0][b][None], np.abs(ROWS[a][:, None] - ROWS[b][None])

    upper, lower = [c for c in G if c.isupper()], [c for c in G if c.islower()]; out = {}
    goal_c, goal_l = white('H', 'H'), white('n', 'n')
    pairs = [(l, r, goal_c) for l in upper for r in upper] + [(l, r, goal_l) for l in upper for r in lower] + [(l, r, goal_l) for l in lower for r in lower]
    for l, r, goal in pairs:
        k = (goal - white(l, r)) * share
        if k < 0:
            dx, dy = apart(l, r)                                                                        # but nowhere closer than `near` in any direction
            while k < 0 and np.where(dx + k > 0, np.hypot(np.maximum(dx + k, 0), dy), 0).min() < near: k += 4
        k = min(k, 14)
        if abs(k) >= 9: out[l, r] = round(k)
    for l in 'FPTVWYrvwy': out[l, '.'] = out[l, ','] = dict(F=-70, P=-84, T=-66, r=-46).get(l, -56)
    for r in '147': out['.', r] = -18
    return out


# ------------------------------------------------------------------ TrueType
def points(c):
    """A contour as points with an on-curve flag; an arc becomes quadratic curves of 30 degrees at most."""
    P = []
    for s in c:
        P.append((at(s, 0), 1))
        if s[0] == 'A':
            n = max(1, math.ceil(abs(s[4] - s[3]) / (PI / 6) - 1e-6)); d = (s[4] - s[3]) / n; q = s[2] / math.cos(d / 2)
            for i in range(n):
                t = s[3] + d * (i + .5); P.append(((s[1][0] + q * math.cos(t), s[1][1] + q * math.sin(t)), 0))
                if i < n - 1: P.append((at(s, (i + 1) / n), 1))
    k = UPM / 1000; return [(round(x * k), round(y * KY * k), on) for (x, y), on in P]


def glyf(contours):
    C = [points([flip(s) for s in reversed(c)]) for c in contours]                                       # TrueType wants the ink on the right
    if not C: return b'', (0, 0, 0, 0)
    C = [[p for i, p in enumerate(c) if p != c[i - 1]] for c in C]; xs, ys = [p[0] for c in C for p in c], [p[1] for c in C for p in c]; box = (min(xs), min(ys), max(xs), max(ys))
    ends = np.cumsum([len(c) for c in C]) - 1; out = struct.pack('>h4h', len(C), *box) + b''.join(struct.pack('>H', e) for e in ends) + struct.pack('>H', 0); fl, X, Y = bytearray(), b'', b''; x = y = 0
    for c in C:
        for px, py, on in c:
            dx, dy, f = px - x, py - y, on; x, y = px, py
            if dx == 0: f |= 16
            elif -256 < dx < 256: f |= 2 | (16 if dx > 0 else 0); X += bytes([abs(dx)])
            else: X += struct.pack('>h', dx)
            if dy == 0: f |= 32
            elif -256 < dy < 256: f |= 4 | (32 if dy > 0 else 0); Y += bytes([abs(dy)])
            else: Y += struct.pack('>h', dy)
            fl.append(f)
    out += bytes(fl) + X + Y; return out + b'\0' * (-len(out) % 4), box


def cmap4(codes):
    """Format 4: codes = sorted [(code, glyph)]."""
    seg = []
    for c, g in codes:
        if seg and c == seg[-1][1] + 1 and g - c == seg[-1][2]: seg[-1][1] = c
        else: seg.append([c, c, g - c])
    seg.append([0xffff, 0xffff, 1]); n = len(seg); e = int(math.log2(n)); U = lambda v: b''.join(struct.pack('>H', x & 0xffff) for x in v)
    t = struct.pack('>HHHH', n * 2, 2 << e, e, n * 2 - (2 << e)) + U(s[1] for s in seg) + b'\0\0' + U(s[0] for s in seg) + U(s[2] for s in seg) + U([0] * n); return struct.pack('>HHH', 4, 6 + len(t), 0) + t


def tables(G, kern, weight):
    order = sorted(G); gid = {c: i + 1 for i, c in enumerate(order)}; k = UPM // 1000; box = [([], 0, [])]
    t = 70; miss = [[('L', (50, 0), (450, 0)), ('L', (450, 0), (450, 750)), ('L', (450, 750), (50, 750)), ('L', (50, 750), (50, 0))], [('L', (50 + t, t), (50 + t, 750 - t)), ('L', (50 + t, 750 - t), (450 - t, 750 - t)), ('L', (450 - t, 750 - t), (450 - t, t)), ('L', (450 - t, t), (50 + t, t))]]
    data, loca, adv, boxes, npt, nct = b'', [0], [], [], 0, 0
    for a, cs in [(500, miss)] + [G[c] for c in order]:
        g, b = glyf(cs); data += g; loca.append(len(data)); adv.append(a * k); boxes.append(b); npt = max(npt, sum(len(points(c)) for c in cs)); nct = max(nct, len(cs))
    n = len(adv); ink = [b for b in boxes if b != (0, 0, 0, 0)]; X0, Y0, X1, Y1 = min(b[0] for b in ink), min(b[1] for b in ink), max(b[2] for b in ink), max(b[3] for b in ink); bold = weight >= 700; T = {}
    T['head'] = struct.pack('>IIIIHHqqhhhhHHhhh', 0x10000, 0x10000, 0, 0x5F0F3CF5, 3, UPM, 3500000000, 3500000000, X0, Y0, X1, Y1, 1 if bold else 0, 8, 2, 1, 0)
    T['hhea'] = struct.pack('>IhhhHhhhhhhhhhhhH', 0x10000, UP * k, -DOWN * k, 0, max(adv), min(b[0] for b in ink), min(a - b[2] for a, b in zip(adv, boxes)), X1, 1, 0, 0, 0, 0, 0, 0, 0, n)
    T['maxp'] = struct.pack('>IHHHHHHHHHHHHHH', 0x10000, n, npt, nct, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)
    T['OS/2'] = struct.pack('>HhHHH10hh10sIIII4sHHHhhhHHIIhhHHH', 4, sum(adv) // n, weight, 5, 0, 1300, 1300, 0, 280, 1300, 1300, 0, 960, 100, 520, 0, bytes([2, 0, 0, 0, 0, 0, 0, 0, 0, 0]), 1, 0, 0, 0, b'NONE', 0x20 if bold else 0x40, ord(order[0]), min(0xffff, ord(order[-1])), UP * k, -DOWN * k, 0, UP * k, DOWN * k, 1, 0, XH * k, CAP * k, 0, 32, 1)
    T['hmtx'] = b''.join(struct.pack('>Hh', a, b[0]) for a, b in zip(adv, boxes)); T['loca'] = b''.join(struct.pack('>I', v) for v in loca); T['glyf'] = data
    sub4 = cmap4([(ord(c), gid[c]) for c in order]); T['cmap'] = struct.pack('>HHHHIHHI', 0, 2, 0, 3, 20, 3, 1, 20) + sub4
    style = 'Bold' if bold else 'Regular'; names = {1: FAMILY, 2: style, 3: f'{FAMILY} {style} 1.0', 4: f'{FAMILY} {style}', 5: 'Version 1.000', 6: f'{FAMILY}-{style}'}; rec, txt = b'', b''
    for i, s in names.items(): e = s.encode('utf-16-be'); rec += struct.pack('>HHHHHH', 3, 1, 0x409, i, len(e), len(txt)); txt += e
    T['name'] = struct.pack('>HHH', 0, len(names), 6 + len(rec)) + rec + txt; T['post'] = struct.pack('>IIhhIIIII', 0x30000, 0, -200, 100, 0, 0, 0, 0, 0); T['gasp'] = struct.pack('>HHHH', 1, 1, 0xffff, 15)
    K = sorted((gid[l], gid[r], v * k) for (l, r), v in kern.items()); m = len(K); e = int(math.log2(m)); body = struct.pack('>HHHH', m, 6 << e, e, m * 6 - (6 << e)) + b''.join(struct.pack('>HHh', *q) for q in K); T['kern'] = struct.pack('>HHHHH', 0, 1, 0, 6 + len(body), 1) + body
    return T


def checksum(b): b += b'\0' * (-len(b) % 4); return sum(struct.unpack(f'>{len(b) // 4}I', b)) & 0xffffffff


def sfnt(T):
    tags = sorted(T); n = len(tags); e = int(math.log2(n)); off = 12 + 16 * n; head = struct.pack('>IHHHH', 0x10000, n, 16 << e, e, n * 16 - (16 << e)); rec, body = b'', b''
    for t in tags: d = T[t]; rec += struct.pack('>4sIII', t.encode(), checksum(d), off + len(body), len(d)); body += d + b'\0' * (-len(d) % 4)
    f = bytearray(head + rec + body); h = off + sum(len(T[t]) + (-len(T[t]) % 4) for t in tags if t < 'head'); f[h + 8:h + 12] = struct.pack('>I', (0xB1B0AFBA - checksum(bytes(f))) & 0xffffffff); return bytes(f)


def woff(f):
    n = struct.unpack('>H', f[4:6])[0]; rec, body, off = b'', b'', 44 + 20 * n
    for i in range(n):
        tag, cs, o, ln = struct.unpack('>4sIII', f[12 + 16 * i:28 + 16 * i]); d = f[o:o + ln]; z = zlib.compress(d, 9); z = z if len(z) < ln else d; rec += struct.pack('>4sIIII', tag, off + len(body), len(z), ln, cs); body += z + b'\0' * (-len(z) % 4)
    return struct.pack('>4sIIHHIHHIIIII', b'wOFF', 0x10000, 44 + len(rec) + len(body), n, 0, len(f), 1, 0, 0, 0, 0, 0, 0) + rec + body


if __name__ == '__main__':
    css = ["/* The typeface of the interface, made by build/typeface.py: do not edit. */"]
    for weight, stem in CUTS.items():
        G = make(stem); K = kerning(G); ttf = sfnt(tables(G, K, weight)); wf = woff(ttf); print(weight, len(G), 'glyphs', len(K), 'pairs', len(ttf), 'bytes', len(wf), 'compressed', {''.join(p): K.get(p) for p in [('T', 'r'), ('T', 'o'), ('A', 'V'), ('V', 'A'), ('L', 'T'), ('r', 'o'), ('o', 'o'), ('n', 'o'), ('O', 'O'), ('v', 'e'), ('T', 'R'), ('R', 'O')]})
        css.append(f"@font-face {{ font-family: {FAMILY}; font-weight: {weight}; src: url(data:font/woff;base64,{base64.b64encode(wf).decode()}) format('woff'); }}")
        if len(sys.argv) > 2: os.makedirs(sys.argv[2], exist_ok=True); open(os.path.join(sys.argv[2], f'{FAMILY}-{weight}.ttf'), 'wb').write(ttf)
    open(sys.argv[1], 'w').write('\n'.join(css) + '\n'); print(sys.argv[1], os.path.getsize(sys.argv[1]) // 1024, 'kB')
