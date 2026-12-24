/** Numbers for the light of the cabin: the 24 lobes of the graphics card against the definition in docs/ARCHITECTURE.md, integrated on the CPU. */
import type { Probes } from '../src/render/probes';
import type { FrameInput, Renderer } from '../src/render/renderer';

const DEG = Math.PI / 180;
/** b_i of a direction in car space, written down from the text of the definition. */
export function lobe(i: number, x: number, y: number, z: number): number {
  const j = i % 8, band = i >> 3, az = Math.atan2(x, y) / DEG, el = Math.asin(Math.max(-1, Math.min(1, z))) / DEG; let da = Math.abs(az - 45 * j) % 360; if (da > 180) da = 360 - da; const A = Math.cos(Math.PI / 2 * Math.min(da / 45, 1)) ** 2, e = [-25, 8, 45]; let B = 0;
  if (el <= e[0]) B = band === 0 ? 1 : 0; else if (el >= e[2]) B = band === 2 ? 1 : 0; else { const k = el < e[1] ? 0 : 1, t = (el - e[k]) / (e[k + 1] - e[k]); if (band === k) B = Math.cos(Math.PI * t / 2) ** 2; if (band === k + 1) B = Math.sin(Math.PI * t / 2) ** 2; } return A * B;
}
/** Direction of a texel of a cube texture: the table of the WebGPU specification. */
function direction(face: number, u: number, v: number): [number, number, number] { const s = 2 * u - 1, t = 2 * v - 1, d = ([[1, -t, -s], [-1, -t, s], [s, 1, t], [s, -1, -t], [s, -t, 1], [-s, -t, -1]] as const)[face], l = Math.hypot(...d); return [d[0] / l, d[1] / l, d[2] / l]; }
const half = (h: number) => { const e = h >> 10 & 31, m = h & 1023; return (h & 32768 ? -1 : 1) * (e ? (e === 31 ? 65504 : 2 ** (e - 15) * (1 + m / 1024)) : 2 ** -14 * m / 1024); };

async function readCube(R: Renderer, t: GPUTexture, m: number): Promise<{ n: number; at(face: number, x: number, y: number, c: number): number }> {
  const d = R.gpu.device, n = t.width >> m, row = Math.ceil(n * 8 / 256) * 256, b = d.createBuffer({ size: row * n * 6, usage: 1 | 8 }), e = d.createCommandEncoder(); e.copyTextureToBuffer({ texture: t, mipLevel: m }, { buffer: b, bytesPerRow: row, rowsPerImage: n }, [n, n, 6]); d.queue.submit([e.finish()]); await b.mapAsync(1); const a = new Uint16Array(b.getMappedRange().slice(0)); return { n, at: (f, x, y, c) => half(a[f * n * row / 2 + y * row / 2 + x * 4 + c]) };
}
async function readLobes(R: Renderer, P: Probes) { const d = R.gpu.device, b = d.createBuffer({ size: P.lobes.size, usage: 1 | 8 }), e = d.createCommandEncoder(); e.copyBufferToBuffer(P.lobes, 0, b, 0, P.lobes.size); d.queue.submit([e.finish()]); await b.mapAsync(1); return new Float32Array(b.getMappedRange().slice(0)); }

export async function check(R: Renderer, P: Probes, i: FrameInput) {
  const run = (n: number) => { for (let k = 0; k < n; k++) { const enc = R.gpu.device.createCommandEncoder(); R.timer.begin(); R.prepare(i); P.prepare(i); P.encode(enc, i); R.gpu.queue.submit([enc.finish()]); } };
  const c = i.car, toCar = (w: number[]) => [0, 1, 2].map(k => w[0] * c[k * 4] + w[1] * c[k * 4 + 1] + w[2] * c[k * 4 + 2]) as [number, number, number];
  // 1: the real surroundings
  run(80); const cube = await readCube(R, P.cube, 0), L = await readLobes(R, P), n = cube.n, sum = new Float64Array(24 * 4), up = new Float64Array(24 * 4), dir = new Float64Array(24 * 3); for (let f = 0; f < 6; f++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const w = direction(f, (x + .5) / n, (y + .5) / n), d = toCar([...w]), s = 2 * (x + .5) / n - 1, t = 2 * (y + .5) / n - 1, dw = 4 / (n * n) / (1 + s * s + t * t) ** 1.5; for (let q = 0; q < 24; q++) { const b = lobe(q, ...d) * dw; if (b <= 0) continue; for (let k = 0; k < 3; k++) { sum[q * 4 + k] += cube.at(f, x, y, k) * b; dir[q * 3 + k] += d[k] * b; } sum[q * 4 + 3] += b; if (d[2] > 0) { for (let k = 0; k < 3; k++) up[q * 4 + k] += cube.at(f, x, y, k) * b; up[q * 4 + 3] += b; } } }
  let worst = 0, area = 0, turn = 0; const table: string[] = []; for (let q = 0; q < 24; q++) { const w = sum[q * 4 + 3], a = [0, 1, 2].map(k => sum[q * 4 + k] / w), g = [L[q * 4], L[q * 4 + 1], L[q * 4 + 2]], e = Math.max(...a.map((v, k) => Math.abs(g[k] - v) / Math.max(v, 1e-3))); worst = Math.max(worst, e); area = Math.max(area, Math.abs(L[96 + q * 4 + 3] / w - 1)); const dl = Math.hypot(dir[q * 3], dir[q * 3 + 1], dir[q * 3 + 2]); turn = Math.max(turn, Math.acos(Math.min(1, (dir[q * 3] * L[96 + q * 4] + dir[q * 3 + 1] * L[97 + q * 4] + dir[q * 3 + 2] * L[98 + q * 4]) / dl)) / DEG); table.push(`${q}: cpu ${a.map(v => v.toFixed(3))}  gpu ${g.map(v => v.toFixed(3))}  dir ${[0, 1, 2].map(k => L[96 + q * 4 + k].toFixed(2))}`); }
  console.log(table.join('\n')); console.log(`surroundings: largest error of a lobe ${(worst * 100).toFixed(2)} %, solid angle ${(area * 100).toFixed(2)} %, direction ${turn.toFixed(2)} degrees; heading of the car ${(Math.atan2(c[4], c[5]) / DEG).toFixed(1)}`);
  if (L.length > 288) console.log('above the horizon: ' + [0, 1, 2, 3, 4, 5, 6, 7].map(q => `${q}: cpu ${[0, 1, 2].map(k => (up[q * 4 + k] / up[q * 4 + 3]).toFixed(3))} gpu ${[0, 1, 2].map(k => L[288 + q * 4 + k].toFixed(3))} (all ${L[q * 4 + 1].toFixed(3)})`).join('\n') + '\nthe other sixteen are the same: ' + Array.from({ length: 64 }, (_, k) => L[32 + k] === L[320 + k]).every(Boolean));
  // 2: worlds that are easy to check in the head
  for (const [name, f] of [['uniform', () => 1], ['left only', d => d[0] < 0 ? 1 : 0], ['ahead only', d => d[1] > 0 ? 1 : 0], ['above only', d => d[2] > 0 ? 1 : 0]] as [string, (d: number[]) => number][]) { const got = await P.testWorld(w => f(toCar(w)), i); console.log(name.padEnd(11), 'low ' + got.slice(0, 8).map(v => v.toFixed(2)).join(' '), ' mid ' + got.slice(8, 16).map(v => v.toFixed(2)).join(' '), ' high ' + got.slice(16, 24).map(v => v.toFixed(2)).join(' '), ' low, above the horizon ' + got.slice(24, 32).map(v => v.toFixed(2)).join(' ')); }
}
