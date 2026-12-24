import { unpackRoute } from './route-decode.ts';

const port = self as unknown as { postMessage: (value: unknown, transfers?: Transferable[]) => void };
self.onmessage = async ({ data }: MessageEvent<{ id: number; bytes: Uint8Array }>) => {
  const { id, bytes } = data;
  try {
    const payload = await unpackRoute(bytes);
    port.postMessage({ id, payload }, [...new Set(Object.values(payload.arrays).map(b => b.buffer as ArrayBuffer))]);
  } catch (e) { port.postMessage({ id, error: String(e) }); }
};
