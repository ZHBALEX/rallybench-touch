/** Is the page drawn by the small graphics unit inside of the processor although there may be a real card? Chrome on Windows ignores the wish for the fast one (crbug 369219127), only its owner can change that in the settings of Windows. */
import type { Gpu } from '../core/gpu';

/** The browser tells the exact name only through WebGL; both use the same card. */
function nameFromWebgl(): string { try { const c = document.createElement('canvas'), g = c.getContext('webgl', { powerPreference: 'high-performance' }) as WebGLRenderingContext | null; if (!g) return ''; const x = g.getExtension('WEBGL_debug_renderer_info'), n = x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; g.getExtension('WEBGL_lose_context')?.loseContext(); return n; } catch { return ''; } }

/** "ANGLE (Intel, Intel(R) UHD Graphics 770 (0x00004680) Direct3D11 vs_5_0 ps_5_0, D3D11)" → "Intel(R) UHD Graphics 770" */
export const shortName = (s: string) => (/^ANGLE \([^,]*, (.*?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*| OpenGL.*|, .*)?\)$/i.exec(s)?.[1] ?? s).replace(/^ANGLE \w+ Renderer: /, '').trim();

/** Name of the built-in graphics unit that draws this page, null = it is a card of its own, or nobody can know. */
export function builtIn(gpu: Gpu): string | null {
  const i = gpu.adapter.info, vendor = i.vendor.toLowerCase(), arch = i.architecture.toLowerCase(), name = shortName(i.description || nameFromWebgl()); if ((i as { isFallbackAdapter?: boolean }).isFallbackAdapter || /swiftshader|basic render|llvmpipe/i.test(name)) return name || 'software';
  if (vendor === 'intel' && !/hpg/.test(arch) && !/\bArc\b.*\b[AB]\d{3}/i.test(name)) return name || 'Intel graphics'; if (vendor === 'amd' && /Radeon(\(TM\))? (Vega \d+ |RX Vega \d+ )?Graphics\b|Radeon(\(TM\))? \d{3}M\b/i.test(name)) return name; return null;
}
export const onWindows = () => /Windows/.test((navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.userAgent);
