import { defineConfig, type Plugin } from 'vite';
import fs from 'fs';
import path from 'path';
import { scores } from './tools/scores_server.ts';

/** During development the data files change all the time: look at the disk for every request, answer 404 when they are missing and 304 when the browser has the same version already. */
const assets = (): Plugin => ({
  name: 'assets', configureServer(server) {
    const root = path.resolve(server.config.root, 'public/assets'), types: Record<string, string> = { '.json': 'application/json', '.avif': 'image/avif', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav', '.svg': 'image/svg+xml' };
    server.middlewares.use('/assets', (req, res) => {
      const f = path.join(root, decodeURIComponent((req.url ?? '').split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.statusCode = 404; res.end(); return; }
      const st = fs.statSync(f), tag = `"${st.size.toString(36)}-${Math.round(st.mtimeMs).toString(36)}"`; res.setHeader('Cache-Control', 'no-cache'); res.setHeader('ETag', tag);
      if (req.headers['if-none-match'] === tag) { res.statusCode = 304; res.end(); return; }
      res.setHeader('Content-Type', types[path.extname(f)] ?? 'application/octet-stream'); res.setHeader('Content-Length', st.size); fs.createReadStream(f).pipe(res);
    });
  },
});

/** During development a drive must not be thrown away, and no error window may lie over it, because somebody edits another file: the page gets no live connection to the server, only the two functions that put its style sheets in. */
const quiet = (): Plugin => ({
  name: 'quiet', configureServer(server) { server.middlewares.use('/@vite/client', (_req, res) => { res.setHeader('Content-Type', 'text/javascript'); res.setHeader('Cache-Control', 'no-cache'); res.end(CLIENT); }); },
});
const CLIENT = `const all = new Map(), none = () => {};
export function updateStyle(id, css) { let s = all.get(id); if (!s) { s = document.createElement('style'); s.dataset.viteDevId = id; document.head.append(s); all.set(id, s); } s.textContent = css; }
export function removeStyle(id) { all.get(id)?.remove(); all.delete(id); }
export const createHotContext = () => new Proxy({ data: {} }, { get: (t, k) => t[k] ?? none }), injectQuery = (url, q) => url + (url.includes('?') ? '&' : '?') + q;
export class ErrorOverlay extends HTMLElement {}`;

export default defineConfig({
  base: './',
  plugins: [quiet(), assets(), scores()],
  server: { port: 5199, strictPort: true, hmr: false, ws: false, watch: { ignored: ['**/public/assets/**', '**/shots/**', '**/pipeline/**', '**/ref/**', '**/docs/**'] } },
  build: { target: 'es2023', chunkSizeWarningLimit: 4000, assetsDir: 'code' },
});
