/**
 * Use the compact fallback only when a phone or tablet has no WebGPU.
 * Windows, ChromeOS and a Mac are always let in, with or without a mouse and a touch screen. An iPad calls itself Macintosh, but no Mac has a touch screen; an Android tablet may call itself a Linux PC, but it has fingers only.
 */
export function isHandheld(n: any = navigator, media = (q: string) => matchMedia(q).matches): boolean {
  const ua: string = n.userAgent ?? '', touch: number = n.maxTouchPoints ?? 0; if (/Windows NT|CrOS/.test(ua)) return false; if (n.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Windows Phone|Mobile Safari/.test(ua)) return true;
  if (/Macintosh/.test(ua)) return touch > 1; return touch > 0 && media('(pointer: coarse)') && !media('(any-pointer: fine)');
}
/** ?pc=1 loads the game in any case, and so do the addresses of tests and pictures (src/app/params.ts). */
export const forced = (search = location.search) => /[?&](pc=1(&|$)|film=|shot=|s=|auto=|keys=|test=)/.test(search);
