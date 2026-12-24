/**
 * Decoded pictures are large: 4096 x 4096 pixels are 64 MB, and on their way to the compressed texture the graphics card needs twice as much again for a moment. All parts of the game ask for their pictures at the same time.
 * Here the pictures wait for each other, so that never more than LIMIT pixels are on the way and the page does not need gigabytes while it loads.
 */
import type { Textures } from '../core/textures';
import { compactAssets } from '../core/texture-budget';

const LARGE = 4096 * 4096;

/** Number of pixels out of the head of an AVIF file (box "ispe": width, height); any other file counts as a large one. */
export function pixels(b: Uint8Array): number {
  let most = 0; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = Math.min(b.length - 16, 4096); for (let i = 4; i < n; i++) if (b[i] === 0x69 && b[i + 1] === 0x73 && b[i + 2] === 0x70 && b[i + 3] === 0x65) most = Math.max(most, v.getUint32(i + 8) * v.getUint32(i + 12)); return most || LARGE;
}

/** From now on the textures are made in turn. A picture makes room for the next one when the graphics card is done with it; if the card is busy with other things, a quarter of a second later. */
export function inTurn(T: Textures, queue: GPUQueue, tell: (/** pixels that are finished */ done: number) => void = () => {}) {
  // Reserve space for original dimensions even when the decoder can resize.
  // One oversize job may always proceed on an empty queue.
  const LIMIT = compactAssets() ? LARGE / 2 : 4 * LARGE;
  let busy = 0, sum = 0; const line: { n: number; go: () => void }[] = [], next = () => { while (line.length && (busy === 0 || busy + line[0].n <= LIMIT)) { const q = line.shift()!; busy += q.n; q.go(); } };
  const pass = async <X>(n: number, work: () => Promise<X>): Promise<X> => { await new Promise<void>(go => { line.push({ n, go }); next(); }); const free = () => { busy -= n; next(); }; try { return await work(); } finally { sum += n; tell(sum); Promise.race([queue.onSubmittedWorkDone(), new Promise(r => setTimeout(r, 250))]).then(free, free); } };
  const image = T.image.bind(T), array = T.array.bind(T); T.image = (b, o) => pass(pixels(b), () => image(b, o)); T.array = (files, o) => pass(files.reduce((a, b) => a + pixels(b), 0), () => array(files, o));
}
