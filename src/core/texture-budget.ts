/** Shared by the controls, the decode queue and the texture uploader. */
export function touchMode(): boolean {
  if (typeof location === 'undefined' || typeof navigator === 'undefined') return false;
  const override = new URLSearchParams(location.search).get('touch');
  if (override === '0' || override === '1') return override === '1';
  return navigator.maxTouchPoints > 0 && (
    (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ||
    /Android|iPhone|iPad|Macintosh|iPod/.test(navigator.userAgent)
  );
}

/** Only regular textures with normalized UVs. The tree impostors and
 * lighting tables are addressed in source pixels and must stay intact. */
export function mobileSide(label = '', bc = false): number {
  if (/^(?:exterior|cabin|driver|wheel) prt$/.test(label)) return 512;
  if (/^(?:under|wheel|props|exterior|driver|cabin) (?:base|nrm|orm|fill|emit)$/.test(label)) {
    return bc && label === 'exterior base' ? 2048 : 1024;
  }
  if (/^(?:scratches|road_agg_[cn])$/.test(label)) return 1024;
  if (/^(?:tile_[nc]|noise|bark_(?:base|nrm)\.avif)$/.test(label)) return 512;
  return 0;
}

/** Drop whole mip levels per layer. An odd size may cease to be BC aligned,
 * in which case the upload uses RGBA exactly as for uncompressed devices. */
export function firstMip(width: number, height: number, cap: number): number {
  if (!cap) return 0;
  return Math.max(0, Math.ceil(Math.log2(Math.max(width, height) / cap)));
}
