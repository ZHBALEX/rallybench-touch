/** Shared decoder for the streaming worker and browsers without worker support. */
import { parsePack } from './pack.ts';

export interface RouteData { meta: any; arrays: Record<string, Uint8Array> }
export async function unpackRoute(bytes: Uint8Array): Promise<RouteData> {
  const p = parsePack(bytes, 'route segment');
  const arrays: RouteData['arrays'] = {};
  await Promise.all(Object.keys(p.entries).map(async key => { arrays[key] = await p.bytes(key); }));
  return { meta: p.meta, arrays };
}
