"""The letters of the interface: a road-sign alphabet made of straight lines and circular arcs with one pen, in the manner of the Norwegian and German signs of the time.

make(w) returns {character: (advance, contours)} for the stem width w; 1000 units per em. The letters are drawn a little too tall and pressed to their height at the end (KY), so that horizontal strokes
come out thinner than stems, which the eye wants."""
from math import asin, atan2, cos, degrees, hypot, radians, sin, sqrt
from outline import PI, Pen, mirror, move, poly, rect, stroke, turn, union

KY = .93
CAP, XH, ASC, DESC, OVER = 700, 516, 742, -188, 9                                                       # heights in the finished font; OVER = how far round shapes go beyond the line
DIGIT = 566                                                                                             # all figures and signs of arithmetic are equally wide
cosd, sind = lambda t: cos(radians(t)), lambda t: sin(radians(t))


def make(w):
    H, X, A, D, o, a = CAP / KY, XH / KY, ASC / KY, DESC / KY, OVER / KY, w / 2; G = {}
    k = lambda base, f=.62: base + (w - 100) * f                                                        # the letters grow a little with the weight

    # ---------------------------------------------------------------- parts
    line = lambda pen, c0=None, c1=None: stroke(pen.path, w, c0, c1)
    stem = lambda x, y0=0, y1=H: rect(x, y0, x + w, y1)
    bar = lambda y, x0, x1: rect(x0, y - a, x1, y + a)                                                   # y = middle of the stroke
    on = lambda cx, cy, r, t, d: Pen(cx + r * cosd(t), cy + r * sind(t), t + 90 * d)                     # starts on a circle at the angle t, d = +1 counter-clockwise, -1 clockwise

    def ring(x0, y0, x1, y1, t=w):
        r = min(x1 - x0, y1 - y0) / 2 - t / 2; u, v = x1 - x0 - t - 2 * r, y1 - y0 - t - 2 * r
        return stroke(Pen(x0 + t / 2, y1 - t / 2 - r, -90).f(v).l(r, 90).f(u).l(r, 90).f(v).l(r, 90).f(u).l(r, 90).path, t, closed=True)

    def level(run, dy, t):
        """Horizontal width of a diagonal stroke of thickness t that covers `run` from its left foot to its right head while it climbs dy."""
        c = t
        for _ in range(20): c = t * hypot(run - c, dy) / dy
        return c

    def leg(x0, y0, x1, y1, c): return poly((x0, y0), (x0 + c, y0), (x1 + c, y1), (x1, y1))              # diagonal with level ends, x = left corners

    def tangent(px, py, cx, cy, r, d):
        """Straight line between a point and a circle that is drawn counter-clockwise (d = 1) or clockwise (-1): heading for the way to the circle, length."""
        q = hypot(cx - px, cy - py); return degrees(atan2(cy - py, cx - px) - d * asin(r / q)), sqrt(q * q - r * r)

    def ess(W, h, inset, t):
        """S: small arcs at the four corners and a straight, falling spine between them."""
        q = h + 2 * o - w; r1, r2 = q * .2355, q * .2475; y1, y2 = h + o - a - r1, -o + a + r2; xl, xr = a + r1 + inset, W - a - r2; x0 = W - a - r1 - inset * 1.2; dx, dy, R = xr - xl, y2 - y1, r1 + r2
        L = sqrt(dx * dx + dy * dy - R * R); d = degrees(atan2(dy, dx) + atan2(R, L)); return line(on(x0, y1, r1, t, 1).l(r1, 90 - t).f(x0 - xl).l(r1, 180 + d).f(L).r(r2, 180 + d).f(xr - a - r2).r(r2, 90 - t))

    def cee(W, h, t): r = (W - w) / 2; y1, y2 = h + o - a - r, -o + a + r; return line(on(a + r, y1, r, t, 1).l(r, 180 - t).f(y1 - y2).l(r, 180 - t))
    def vee(W, h, y=0, t=w * .97): c = level(W / 2 + w * .52, h - y, t); e = W / 2 - w * .52; p = leg(e, y, 0, h, c); return [p, mirror(p, W)]
    def ex(W, h): p = leg(0, 0, W - level(W, h, w * .95), h, level(W, h, w * .95)); return [p, mirror(p, W)]
    def zed(W, h): c = level(W, h, w * .97); return [bar(h - a, 0, W), bar(a, 0, W), leg(0, 0, W - c, h, c)]
    def kay(W, h, y0, y1):
        """Arm and leg of K: the arm would meet the stem's middle at y0, the leg leaves it at y1."""
        c = level(W - w - 15, h - y0, w * .97); m = (h - y0) / (W - 6 - c - w * .4); x = lambda y: W - 6 - c - (h - y) / m; e = w - 4; q = c * .97
        return [poly((e, h - m * (W - 6 - c - e)), (e, h - m * (W - 6 - e)), (W - 6, h), (W - 6 - c, h)), leg(W + 6 - q, 0, x(y1) + (c - q) / 2, y1, q)]

    def put(ch, W, shapes, left, right): G[ch] = (W, shapes, left, right)
    s, r_, d_ = 80, 50, 12                                                                              # space beside a stem, a round shape, a diagonal
    if w != 100: s -= (w - 100) * .1; r_ -= (w - 100) * .1

    # ---------------------------------------------------------------- capitals
    W = k(600); y = H * .235; p = leg(0, 0, W / 2 - w * .55, H, level(W / 2 + w * .55, H, w * .97)); e = (W / 2 - w * .55) / H * y + w * .5; put('A', W, [p, mirror(p, W), bar(y, e, W - e)], d_, d_)
    y = H * .525; u, v = k(488), k(520); r, q = (H - a - y) / 2, (y - a) / 2; put('B', v, [stem(0), line(Pen(a, H - a, 0).f(u - w - r).r(r, 180).f(u - w - r)), line(Pen(a, y, 0).f(v - w - q).r(q, 180).f(v - w - q))], s, r_ - 6)
    W = k(528); put('C', W - (W - w) / 2 * (1 - cosd(24)) + 4, [cee(W, H, 24)], r_, 34)
    W = k(536); r = 212; put('D', W, [stem(0), line(Pen(a, H - a, 0).f(W - w - r).r(r, 90).f(H - w - 2 * r).r(r, 90).f(W - w - r))], s, r_)
    W = k(440, .5); put('E', W, [stem(0), bar(H - a, a, W), bar(H * .52, a, W * .93), bar(a, a, W)], s, 36)
    W = k(428, .5); put('F', W, [stem(0), bar(H - a, a, W), bar(H * .5, a, W * .92)], s, 22)
    W = k(545); r = (W - w) / 2; y1, y2, y = H + o - a - r, -o + a + r, H * .455; put('G', W, [line(on(a + r, y1, r, 24, 1).l(r, 156).f(y1 - y2).l(r, 180).f(y + a - y2)), bar(y, a + r + 6, W - a)], r_, s - 14)
    W = k(536); put('H', W, [stem(0), stem(W - w), bar(H * .52, a, W - a)], s, s)
    put('I', w, [stem(0)], s, s)
    W = k(430); r = 150; put('J', W, [line(Pen(W - a, H, -90).f(H - r - a + o).r(r, 90).f(W - w - r - 70).r(r, 34))], 26, s)
    W = k(560); put('K', W, [stem(0)] + kay(W, H, H * .31, H * .57), s, d_ - 6)
    W = k(420, .5); put('L', W, [stem(0), bar(a, a, W)], s, 22)
    W = k(664, .9); y = H * .27; c = level(W / 2 + w * .5, H - y, w * .93); p = leg(W / 2 - c / 2, y, 0, H, c); put('M', W, [stem(0), stem(W - w), p, mirror(p, W)], s, s)
    W = k(552, .7); c = level(W, H, w * .95); put('N', W, [stem(0), stem(W - w), leg(W - c, 0, 0, H, c)], s, s)
    W = k(552); O = [ring(0, -o, W, H + o)]; put('O', W, O, r_, r_); put('Q', W, O + [stroke(Pen(W * .56, H * .235, -50).f(H * .335).path, w * .95)], r_, r_ - 8)
    W = k(500); y = H * .435; r = (H - a - y) / 2; P = [stem(0), line(Pen(a, H - a, 0).f(W - w - r).r(r, 180).f(W - w - r))]; put('P', W, P, s, r_ - 12)
    V = k(524); c = w * 1.03; put('R', V, P + [leg(V - c, 0, W * .6 - c / 2, y, c)], s, d_ + 4)
    W = k(500); put('S', W, [ess(W, H, 6, 27)], r_ - 8, r_ - 8)
    W = k(500, .5); put('T', W, [bar(H - a, 0, W), stem(W / 2 - a)], 18, 18)
    W = k(536); r = (W - w) / 2; put('U', W, [line(Pen(a, H, -90).f(H - r - a + o).l(r, 180).f(H - r - a + o))], s - 4, s - 4)
    W = k(584); put('V', W, vee(W, H), d_, d_)
    W, t = k(500, .8), w * .92; p, m = vee(W, H, 0, t), W - level(W / 2 + w * .52, H, t); put('W', W + m, p + [move(q, m) for q in p], d_ + 2, d_ + 2)
    W = k(572); put('X', W, ex(W, H), d_, d_)
    W = k(570); y = H * .41; put('Y', W, vee(W, H, y) + [stem(W / 2 - a, 0, y + w * .3)], d_ - 2, d_ - 2)
    W = k(500); put('Z', W, zed(W, H), 34, 34)

    # ---------------------------------------------------------------- small letters
    arch = lambda x, r: line(Pen(x + a, X + o - a - r - 2, 90).f(2).r(r, 180).f(X + o - a - r))
    W = k(462); r = (W - w) / 2; n = [stem(0, 0, X), arch(0, r)]; put('n', W, n, s - 2, s - 6); put('h', W, [stem(0, 0, A), arch(0, r)], s - 2, s - 6); put('u', W, [turn(q, W, X) for q in n], s - 6, s - 2)
    r = (k(436) - w) / 2; put('m', 4 * r + w, [stem(0, 0, X), arch(0, r), arch(2 * r, r)], s - 2, s - 6)
    W = k(476); O = [ring(0, -o, W, X + o)]; put('o', W, O, r_, r_); put('b', W, O + [stem(0, 0, A)], s - 2, r_); put('d', W, O + [stem(W - w, 0, A)], r_, s - 2); put('p', W, O + [stem(0, D, X)], s - 2, r_); put('q', W, O + [stem(W - w, D, X)], r_, s - 2)
    r = 158; put('g', W, O + [line(Pen(W - a, X, -90).f(X - D - a - r).r(r, 90).f(W - w - r - 92).r(r, 30))], r_, s - 2)
    W = k(446); put('c', W - (W - w) / 2 * (1 - cosd(30)) + 4, [cee(W, X, 30)], r_, 30)
    W = k(474); r = (W - w) / 2; y1, y2, y, b = X + o - a - r, -o + a + r, X * .475, w * .46; put('e', W, [line(Pen(W - a, y - b, 90).f(y1 - y + b).l(r, 180).f(y1 - y2).l(r, 146)), rect(a, y - b, W - a, y + b)], r_, r_ - 8)
    W = k(440); r = (W - w) / 2 - 6; y = X * .575; q = (y - a) / 2; put('a', W, [line(Pen(W - a, 0, 90).f(X + o - a - r).l(r, 157)), line(Pen(W - a, y, 180).f(W - w - q).l(q, 180).f(W - w - q))], 36, s - 8)
    W = k(330, .4); r, x = 118, 78; put('f', W, [line(Pen(x + a, 0, 90).f(A - a - r).r(r, 90).f(W - x - a - r)), bar(X - a, 0, W - 6)], 14, 6)
    r, x = 112, 80; put('t', W, [line(Pen(x + a, X + 138, -90).f(X + 138 - a - r).l(r, 90).f(W - x - a - r)), bar(X - a, 0, W - 2)], 14, 22)
    dot = rect(-2, X + 88, w + 2, X + 92 + w * 1.06); r = 96; put('i', w, [stem(0, 0, X), dot], s - 2, s - 2); put('j', w, [line(Pen(a, X, -90).f(X - D - a - r).r(r, 90).f(44)), dot], s - 2, s - 2); r = 86; put('l', a + r + 66, [line(Pen(a, A, -90).f(A - a - r).l(r, 90).f(66))], s - 2, 26)
    W = k(470); put('k', W, [stem(0, 0, A)] + kay(W, X, X * .24, X * .55), s - 2, d_ - 4)
    r = 168; put('r', a + r + (r + a) * sind(17), [stem(0, 0, X), line(Pen(a, X + o - a - r - 2, 90).f(2).r(r, 107))], s - 2, 6)
    W = k(418); put('s', W, [ess(W, X, 3, 24)], r_ - 14, r_ - 14)
    W = k(478); p = vee(W, X); put('v', W, p, d_ - 2, d_ - 2); c = level(W / 2 + w * .52, X, w * .97); e = W / 2 + w * .52 - c; put('y', W, [p[0], leg(e + (W - c - e) * D / X, D, W - c, X, c)], d_ - 2, d_ - 2)
    W, t = k(420, .8), w * .9; p, m = vee(W, X, 0, t), W - level(W / 2 + w * .52, X, t); put('w', W + m, p + [move(q, m) for q in p], d_, d_)
    W = k(470); put('x', W, ex(W, X), d_ - 2, d_ - 2); W = k(426); put('z', W, zed(W, X), 30, 30)

    # ---------------------------------------------------------------- figures
    def fig(ch, W, shapes, shift=0): G[ch] = (W, shapes, (DIGIT - W) / 2 + shift, (DIGIT - W) / 2 - shift)
    W = k(486); fig('0', W, [ring(0, -o, W, H + o)])
    W = k(262, .6); y = H - 178; fig('1', W, [stem(W - w), poly((W - w, H), (W - a, H), (W - w, H - w * 1.1), (0, y - w * .52), (0, y + w * .52))], -14)
    W = k(478); r = (W - w) / 2 - 2; cx, cy, f = a + r + 2, H + o - a - r, w * .7; h, L = tangent(f, 0, cx, cy, r, 1); fig('2', W, [line(on(cx, cy, r, 163, -1).r(r, 73 - h + 180).f(L), None, 0), rect(w, 0, W, w)])
    W = k(490); y, t = H * .53, 152; r, q = (H + o - a - y) / 2, (y + o - a) / 2; u, v, e = W - 16 - a - r, W - a - q, W * .3; fig('3', W, [line(on(u - 30, H + o - a - r, r, t, -1).r(r, t - 90).f(30).r(r, 180).f(u - e)), line(Pen(e, y, 0).f(v - e).r(q, 180).f(34).r(q, t - 92))])
    W = k(536); x, y = W - w - 66, H * .262; c = level(x + w, H - y - a, w * .95); fig('4', W, [stem(x), bar(y, 0, W), leg(0, y + a, x + w - c, H, c)])
    W = k(480); r = W / 2 - a - 2; cx, cy, x = W - a - r, a + r - o, 34; fig('5', W, [bar(H - a, x, W - 26), stem(x, cy + r, H), line(Pen(x, cy + r, 0).f(cx - x).r(r, 236), 90)])
    W = k(496); r = (W - w) / 2; cy = a + r - o; h, L = tangent(W * .7, H, W / 2, cy, r, 1); six = [ring(0, -o, W, W - o), line(Pen(W * .7, H, h).f(L), 0)]; fig('6', W, six, 2); fig('9', W, [turn(q, W, H) for q in six], -2)
    W = k(474); f = 84; c = level(W - f, H - w, w * .98); fig('7', W, [bar(H - a, 0, W), leg(f, 0, W - c, H - w, c)], 4)
    W = k(500); y = H * .535; fig('8', W, [ring(0, -o, W, y + a), ring(20, y - a, W - 20, H + o)])

    # ---------------------------------------------------------------- marks
    p, b, y = w * 1.1, w * .88, H * .47; h = p / KY; pt = lambda y: rect(0, y, p, y + h); comma = poly((0, h), (p, h), (p * .5, -w * .95), (-p * .14, -w * .95)); rule = lambda y, W: rect(0, y - b / 2, W, y + b / 2); post = lambda x, y0, y1: rect(x - b / 2, y0, x + b / 2, y1)
    put('.', p, [pt(0)], 52, 52); put(':', p, [pt(0), pt(X - h)], 62, 62); put('·', p, [pt((X - h) / 2)], 70, 70); put(',', p, [comma], 52, 48); put(';', p, [comma, pt(X - h)], 60, 60); put('’', p, [move(comma, 0, H - h)], 34, 34)
    put('-', 240, [rule(X * .5, 240)], 44, 44); put('–', 420, [rule(X * .5, 420)], 44, 44); W = 430; m = W / 2
    fig('−', W, [rule(y, W)]); fig('+', W, [rule(y, W), post(m, y - m / KY, y + m / KY)]); fig('±', W, [rule(y + 70, W), post(m, y - 120, y + 260), rule(b / 2, W)]); fig('=', W, [rule(y + 98, W), rule(y - 98, W)])
    c = b * 1.41421; m = 165; q = poly((0, y - m), (c, y - m), (2 * m + c, y + m), (2 * m, y + m)); fig('×', 2 * m + c, [q, mirror(q, 2 * m + c)])
    c = level(330, H + 100, w * .86); put('/', 330, [leg(0, -60, 330 - c, H + 40, c)], 10, 10); put('|', b, [rect(0, D, b, A)], 80, 80)
    t = w * .82; u, v = 270 + w * .3, H * .47; W = 2 * u + 170; c = level(W * .52, H, t); put('%', W, [ring(0, H + o - v, u, H + o, t), ring(W - u, -o, W, v - o, t), leg(W * .24, 0, W * .76 - c, H, c)], 40, 40)
    put('°', 270, [ring(0, H + o - 270 / KY, 270, H + o, w * .74)], 34, 34)
    r, t = 620, .62; W = r - sqrt((r - w * .95) ** 2 - ((r - a * .95) * sin(t)) ** 2); q = stroke([('A', (r, (A + D) / 2), r - a * .95, PI - t, PI + t)], w * .95, 0, 0); put('(', W, [q], 58, 14); put(')', W, [mirror(q, W)], 14, 58)
    put("'", w * .95, [rect(0, H - 235, w * .95, H)], 46, 46); put('"', w * 2.6, [rect(0, H - 235, w * .92, H), rect(w * 1.68, H - 235, w * 2.6, H)], 46, 46)
    put('!', p, [pt(0), poly((p / 2 - a * .9, h + 76), (p / 2 + a * .9, h + 76), (p / 2 + a * 1.1, H), (p / 2 - a * 1.1, H))], 66, 66)
    W = k(440); r = (W - w) / 2; q = on(W / 2, H + o - a - r, r, 160, -1).r(r, 196).f(30).l(r * .7, 36).f(2); put('?', W, [line(q, None, 0), move(pt(0), q.p[0] - p / 2)], 28, 28)
    W, e, v = 560, 236, w * .9; c = v * 1.41421; tip = leg(W - c - e, y - e, W - c, y, c); q = [tip, leg(W - c, y, W - c - e, y + e, c), rect(0, y - v / 2, W - c * .8, y + v / 2)]; put('→', W, q, 60, 60); put('←', W, [mirror(t, W) for t in q], 60, 60)

    out = {' ': (238, [])}
    for ch, (W, shapes, l, r) in G.items(): out[ch] = (round(W + l + r), move(union(shapes), l))
    return out
