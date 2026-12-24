/** Map of the stage, to check track.pack, run.pack and scatter.pack by eye: ground with height lines, what grows on it, solid things, the centre line in the colours of the film's speed, the shots of the film; below it the profile. The darker parts at both ends are the mirror images behind the start and behind the finish (src/world/ends.ts).
 *
 *    test/stage.html                      the whole stage
 *    test/stage.html?s=820&zoom=14        a place, pixels per metre (also: drag, mouse wheel; the text tells what lies under the pointer)
 *    …&no=plants,solids,line,ground       leaves layers out (keys 1–4 switch them) */
import { loadPack } from '../src/core/pack.ts';
import { FINISH, SPLITS, START } from '../src/game/stage.ts';
import { REACH } from '../src/world/ends.ts';
import { centrePoint, surfacePoint, Track } from '../src/world/track.ts';

const q = new URLSearchParams(location.search), num = (k: string, d: number) => q.has(k) ? Number(q.get(k)) : d, BASE = '/assets/stage/';
const cv = document.getElementById('v') as HTMLCanvasElement, g = cv.getContext('2d')!, text = document.getElementById('t')!, W = cv.width = num('w', innerWidth), H = cv.height = num('h', innerHeight), PROFILE = 130, MAP = H - PROFILE;
const [T, pack] = await Promise.all([Track.load(BASE), loadPack(BASE + 'scatter.pack')]), inst = await pack.get('inst') as Uint8Array, xyz = new Float32Array(inst.buffer, inst.byteOffset, inst.byteLength / 4), P = centrePoint(), F = surfacePoint(), at = { s: 0, d: 0 }, LO = -REACH, HI = T.length + REACH;

// ---------------------------------------------------------------- colours
const GROWS: Record<string, [number, number, number]> = { spruce: [38, 84, 58], young: [58, 112, 70], pine: [74, 104, 62], birch: [206, 168, 48], small: [206, 168, 48], rowan: [204, 84, 40], shrub: [150, 132, 52], sapling: [150, 150, 60], fern: [112, 138, 48], bracken: [160, 116, 50], berry: [96, 74, 50], heather: [138, 78, 112], grass: [122, 146, 62], sedge: [150, 150, 84], moss: [92, 122, 44], stick: [116, 98, 80], stump: [150, 110, 74], log: [150, 110, 74], root: [150, 110, 74], boulder: [150, 152, 150], stone: [128, 128, 126], leaf: [214, 150, 40], litter: [170, 130, 70] };
const SOLID: Record<string, string> = { tree: '#0d2b1c', stump: '#8a5a34', log: '#a56d3f', boulder: '#c9ccca', stack: '#e0a45a', post: '#ffffff', pole: '#ff5a3c', board: '#ffd400', sign: '#ff2d55', fence: '#d9b48a', tape: '#ff7a7a', culvert: '#58c7ff', bush: '#5d8a3a' };
const speed = (v: number) => { const u = Math.min(Math.max((v - 8) / 32, 0), 1); return `hsl(${205 - 205 * u} 90% ${58 - 6 * u}%)`; };
const sprites = (pack.meta.classes as { name: string; first: number; count: number }[]).map(c => ({ ...c, rgb: GROWS[c.name.split('_')[0]] ?? [200, 0, 200], size: /^(spruce|pine|birch)/.test(c.name) ? 1.5 : /young|small|rowan|shrub|sapling|root/.test(c.name) ? .8 : /boulder|fern|bracken|log|stump/.test(c.name) ? .35 : .1 })).sort((a, b) => a.size - b.size);

// ---------------------------------------------------------------- view: middle of the map in the world, pixels per metre
let X = 0, Y = 0, Z = 1; const show = new Set(['ground', 'plants', 'solids', 'line'].filter(k => !(q.get('no') ?? '').split(',').includes(k)));
if (q.has('s')) { T.sample(num('s', 0), P); X = P.x; Y = P.y; Z = num('zoom', 12); }
else { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (let s = LO; s <= HI; s += 5) { T.sample(s, P); a = Math.min(a, P.x); b = Math.max(b, P.x); c = Math.min(c, P.y); d = Math.max(d, P.y); } X = (a + b) / 2; Y = (c + d) / 2; Z = Math.min((W - 90) / (b - a + 60), (MAP - 40) / (d - c + 60)); }
const sx = (x: number) => W / 2 + (x - X) * Z, sy = (y: number) => MAP / 2 - (y - Y) * Z, way = (d: number, from = LO, to = HI, ds = Math.max(1 / Z, .25)) => { g.beginPath(); for (let s = from; s <= to; s += ds) { T.sample(s, P); const c = Math.cos(P.heading), n = Math.sin(P.heading), x = sx(P.x + c * d), y = sy(P.y - n * d); if (s === from) g.moveTo(x, y); else g.lineTo(x, y); } };

function ground(step: number, im: ImageData) {
  const a = im.data, D = 24, half = T.meta.halfWidth, lines = Z > 6 ? .1 : Z > 2.5 ? .25 : 1; let hint = NaN;
  for (let j = 0; j < MAP; j += step) for (let i = 0; i < W; i += step) {
    const x = X + (i + step / 2 - W / 2) / Z, y = Y - (j + step / 2 - MAP / 2) / Z; T.project(x, y, hint, at); if (at.s < LO || at.s > HI || Math.abs(at.d) > D) { hint = NaN; T.project(x, y, hint, at); if (at.s < LO || at.s > HI || Math.abs(at.d) > D) continue; } hint = at.s;
    const { s, d } = at, e = Math.max(.6 / Z, .06), n = T.normal(s, d, undefined, e), z = T.height(s, d), light = .55 + .75 * Math.max(-.6 * n.x + .6 * n.y + .53 * n.z, 0), l = Math.abs(z / lines - Math.round(z / lines)) * lines, slope = Math.sqrt(1 - n.z * n.z) / n.z; let r = 78, G = 80, b = 66;
    T.sample(s, P); const on = d > -P.edgeL && d < P.edgeR; if (on) { r = G = b = 104; }
    if (Math.abs(d) < 8) { T.surface(s, d, F); const w = Math.min(F.water / .02, 1), m = on ? F.dirt * .8 : 0; if (F.patch > .5) { r *= .72; G *= .72; b *= .74; } r += (134 - r) * m; G += (108 - G) * m; b += (78 - b) * m; r += (40 - r) * w; G += (110 - G) * w; b += (190 - b) * w; }
    let k = s < 0 || s > T.length ? light * .7 : light; if (!on && l < .6 / Z * Math.max(slope, .02)) k *= 1.45; void half;
    for (let v = j; v < Math.min(j + step, MAP); v++) for (let u = i; u < Math.min(i + step, W); u++) { const o = 4 * (v * W + u); a[o] = r * k; a[o + 1] = G * k; a[o + 2] = b * k; a[o + 3] = 255; }
  }
}
function plants(im: ImageData) {
  const a = im.data; for (const c of sprites) {
    const R = Math.max(Math.round(c.size * Z), 0), [r, G, b] = c.rgb, k = Z < 3 && c.size < .3 ? .16 : .8;
    for (let i = c.first; i < c.first + c.count; i++) { const x = Math.round(sx(xyz[4 * i])), y = Math.round(sy(xyz[4 * i + 1])); if (x < -R || y < -R || x >= W + R || y >= MAP + R) continue; for (let v = Math.max(y - R, 0); v <= Math.min(y + R, MAP - 1); v++) for (let u = Math.max(x - R, 0); u <= Math.min(x + R, W - 1); u++) { if ((u - x) ** 2 + (v - y) ** 2 > R * R + .5) continue; const o = 4 * (v * W + u); a[o] += (r - a[o]) * k; a[o + 1] += (G - a[o + 1]) * k; a[o + 2] += (b - a[o + 2]) * k; a[o + 3] = 255; } }
  }
}
const label = (s: number, d: number, t: string, c: string, size = 12) => { T.sample(s, P); const x = sx(P.x + Math.cos(P.heading) * d), y = sy(P.y - Math.sin(P.heading) * d); g.font = `600 ${size}px system-ui`; g.lineWidth = 3; g.strokeStyle = '#14171ae0'; g.strokeText(t, x, y); g.fillStyle = c; g.fillText(t, x, y); };

function draw(step = 1) {
  const im = g.createImageData(W, H); for (let i = 0; i < im.data.length; i += 4) { im.data[i] = 20; im.data[i + 1] = 23; im.data[i + 2] = 26; im.data[i + 3] = 255; } if (show.has('ground')) ground(step, im); if (show.has('plants')) plants(im); g.putImageData(im, 0, 0);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if (show.has('line')) {
    g.lineWidth = 1; g.strokeStyle = '#ffffff90'; if (Z > 4) for (const d of [-T.meta.halfWidth, T.meta.halfWidth]) { way(d); g.stroke(); }
    g.lineWidth = Math.max(2.4, .12 * Z); const n = 4; for (let s = 0; s < T.length; s += n) { T.sample(s, P); g.strokeStyle = speed(P.lineV); const d = P.lineD; way(Z > 4 ? d : 0, s, Math.min(s + n, T.length), n / 4); g.stroke(); }
  }
  if (show.has('solids') && Z > 2.5) for (const o of T.solids) { const x = sx(o.x), y = sy(o.y), r = Math.max(o.r * Z, o.type === 'bush' ? 1 : 1.6); if (x < -9 || y < -9 || x > W + 9 || y > MAP + 9) continue; g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = SOLID[o.type]; g.fill(); if (o.kind !== 'bends') { g.lineWidth = 1; g.strokeStyle = '#000a'; g.stroke(); } }
  else if (show.has('solids')) for (const o of T.solids) if (o.type === 'sign' || o.type === 'board' || o.type === 'stack' || o.type === 'culvert') { g.beginPath(); g.arc(sx(o.x), sy(o.y), 2.6, 0, 7); g.fillStyle = SOLID[o.type]; g.fill(); }
  if (show.has('line')) {
    const every = Z > 8 ? 10 : Z > 3 ? 50 : 100; for (let s = 0; s <= T.length; s += every) label(s, Z > 4 ? 5 : 26, String(s), '#e8edf0', 11);
    if (Z < 4) for (const [n, c] of Object.entries(T.runMeta!.shots)) { g.lineWidth = 3; g.strokeStyle = '#7fd1ff90'; way(-13 - 5 * (Object.keys(T.runMeta!.shots).indexOf(n) % 2), c.s0, c.s1, 2); g.stroke(); label((c.s0 + c.s1) / 2, -44, n, '#9fdcff'); }
    label(START, Z > 4 ? -5 : -26, 'start', '#fff', 13); label(FINISH, Z > 4 ? -5 : -26, 'finish', '#fff', 13); for (const k of SPLITS) label(k * T.length, Z > 4 ? -5 : -26, 'split', '#fff', 12);
  }
  // profile: height of the road, land 6 m beside it, speed of the film, open sky
  g.fillStyle = '#0e1113'; g.fillRect(0, MAP, W, PROFILE); const x = (s: number) => 40 + s / T.length * (W - 60), z0 = Math.min(...[...Array(201)].map((_, i) => T.profile(i / 200 * T.length))), z1 = Math.max(...[...Array(201)].map((_, i) => T.profile(i / 200 * T.length))), y = (z: number) => H - 24 - (z - z0) / (z1 - z0) * (PROFILE - 52), curve = (f: (s: number) => number, c: string, w = 1) => { g.beginPath(); for (let i = 0; i < W - 60; i++) { const s = i / (W - 61) * T.length; g.lineTo(x(s), f(s)); } g.lineWidth = w; g.strokeStyle = c; g.stroke(); };
  curve(s => y(T.height(s, -6)), '#6f8f5a'); curve(s => y(T.height(s, 6)), '#a08a55'); curve(s => { T.sample(s, P); return H - 24 - P.lineV / 45 * (PROFILE - 52); }, '#ff9d3c'); curve(s => { T.sample(s, P); return H - 24 - P.open * 26; }, '#4f7fa0'); curve(s => y(T.profile(s)), '#fff', 2);
  g.fillStyle = '#aeb8bd'; g.font = '11px system-ui'; for (let s = 0; s <= T.length; s += 100) g.fillText(String(s), x(s), H - 10); g.textAlign = 'left'; g.fillText(`profile ${z0.toFixed(1)} … ${z1.toFixed(1)} m (white), land 6 m to the left / right (green / brown), speed of the film (orange, top = 45 m/s), open sky (blue)`, 44, MAP + 10);
}
const tell = (x: number, y: number) => {
  T.project(X + (x - W / 2) / Z, Y - (y - MAP / 2) / Z, NaN, at); T.surface(at.s, at.d, F); T.sample(at.s, P); const w = T.toWorld(at.s, at.d), near = T.solidsNear(w.x, w.y, 1.2).map(o => `${o.type} ${o.index} (r ${o.r.toFixed(2)}, ${o.kind}, up to ${(o.top - w.z).toFixed(2)} m)`).slice(0, 4);
  text.textContent = `${T.length} m, ${T.solids.length} solids, ${pack.meta.classes.reduce((n: number, c: any) => n + c.count, 0).toLocaleString('en')} things of ${pack.meta.variants.length} kinds\ns ${at.s.toFixed(1)}  d ${at.d.toFixed(2)}   ground ${w.z.toFixed(2)} m (road ${(w.z - P.z).toFixed(2)})   water ${(F.water * 1000).toFixed(0)} mm  dirt ${F.dirt.toFixed(2)}  soft ${F.soft.toFixed(2)}\nfilm ${(P.lineV * 3.6).toFixed(0)} km/h on d ${P.lineD.toFixed(2)}   radius ${Math.abs(1 / P.curvature) > 999 ? '–' : (1 / P.curvature).toFixed(0) + ' m'}${near.length ? '\n' + near.join('\n') : ''}`;
};
let later = 0; const soon = () => { draw(4); clearTimeout(later); later = setTimeout(draw, 180); };
let grab: { x: number; y: number } | null = null; cv.onpointerdown = e => { grab = { x: e.clientX, y: e.clientY }; cv.setPointerCapture(e.pointerId); }; cv.onpointerup = () => { grab = null; }; cv.onpointermove = e => { if (grab) { X -= (e.clientX - grab.x) / Z; Y += (e.clientY - grab.y) / Z; grab = { x: e.clientX, y: e.clientY }; soon(); } tell(e.clientX, e.clientY); };
cv.addEventListener('wheel', e => { e.preventDefault(); const k = Math.exp(-e.deltaY * .0015), dx = (e.clientX - W / 2) / Z, dy = -(e.clientY - MAP / 2) / Z; Z = Math.min(Math.max(Z * k, .3), 200); X += dx - (e.clientX - W / 2) / Z; Y += dy + (e.clientY - MAP / 2) / Z; soon(); }, { passive: false });
addEventListener('keydown', e => { const k = ['ground', 'plants', 'solids', 'line'][Number(e.key) - 1]; if (k) { if (!show.delete(k)) show.add(k); draw(); } });
draw(); tell(W / 2, MAP / 2); (window as any).__ready = true;
