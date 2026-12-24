/** One broken part must not turn the whole picture white or black: every part is tried out before it stays. */

/** Remembers all fields of some objects (lists as copies) and can put them back: whatever a part has hooked in is gone again. */
export function remember(...objects: object[]): () => void {
  const kept = objects.map(o => Object.entries(o).map(([k, v]) => [k, v, Array.isArray(v) ? [...v] : null] as const));
  return () => objects.forEach((o: any, i) => { const had = new Set<string>(); for (const [k, v, list] of kept[i]) { had.add(k); if (o[k] !== v) o[k] = v; if (list) { v.length = 0; v.push(...list); } } for (const k of Object.keys(o)) if (!had.has(k)) delete o[k]; });
}

/** Does something with the graphics card and tells what was wrong with it, '' = nothing. Only one at a time: the scopes of WebGPU belong to the whole device. */
export async function tryOut(d: GPUDevice, work: () => unknown): Promise<string> {
  let why = ''; d.pushErrorScope('out-of-memory'); d.pushErrorScope('validation'); try { await work(); } catch (e) { why = e instanceof Error ? e.message : String(e); }
  for (let k = 0; k < 2; k++) { const e = await d.popErrorScope().catch(() => null); if (e && !why) why = e.message; } return why;
}

/** The first lines of a long message of the compiler. */
export const brief = (s: string, n = 260) => s.replace(/\s*\n\s*/g, ' · ').trim().slice(0, n);
