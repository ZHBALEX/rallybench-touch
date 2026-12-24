/** Rules for the name on the time card, the same in the browser and on the server. */
export const NAME_MIN = 2, NAME_MAX = 16;

/** A place on the form: a Latin letter with at most two marks above or below it, a figure, a space or one of . _ - */
const PLACE = /(?:(?=\p{L})\p{Script=Latin}\p{M}{0,2}|[0-9 ._-])/gu;
export const places = (s: string): string[] => s.match(PLACE) ?? [];

/** What stays of a text while somebody is typing: one form for every letter, no signs that are not allowed (a table that everybody can read: Latin letters only), no double spaces, not too long. */
export const typed = (s: string): string => places(places(s.normalize('NFKC').replace(/\s+/g, ' ')).join('').replace(/ {2,}/g, ' ').replace(/^ /, '')).slice(0, NAME_MAX).join('');

/** The finished name, or '' when the text is none: 2 to 16 places, and not only dots and lines. */
export function cleanName(s: unknown): string { if (typeof s !== 'string' || s.length > 200) return ''; const n = typed(s).trimEnd(); return places(n).length >= NAME_MIN && /[\p{L}\p{Nd}]/u.test(n) ? n : ''; }
