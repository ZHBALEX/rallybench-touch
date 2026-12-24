/** Names that nobody wants to read in public: a coarse sieve that sees through capitals, figures instead of letters, repeated letters and separators. The words are written backwards, so that nobody has to read them here. */
const back = (s: string) => s.split(' ').map(w => [...w].reverse().join(''));
/** Not allowed anywhere in a name, and only as a whole name or word (they are parts of harmless names). */
const ANYWHERE = back('kcuf reggin aggin toggaf erohw tihsllub reltih tsipar elihpodep anigav nrop kcidgib');
const ALONE = back('tihs ytihs hctib kcid kcoc yssup tuls gaf epar izan sinep muc ssa elohssa dratsab tnuc tawt knaw kkk 8841');
/** Figures that stand for letters. */
const LATIN: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g' };

const thin = (s: string) => s.replace(/(.)\1+/gu, '$1');
export function isRude(name: string): boolean {
  const low = name.toLowerCase().normalize('NFKD').replace(/(?<=[a-z])\p{M}/gu, '').normalize('NFC'), words = low.split(/[^\p{L}\p{Nd}]+/u).filter(Boolean), swap = (s: string) => [...s].map(c => LATIN[c] ?? c).join('');
  const forms = (s: string) => [s, swap(s)].flatMap(t => [t, thin(t)]), all = forms(words.join('')), each = [...words, words.join('')].flatMap(forms);
  return ANYWHERE.some(w => all.some(t => t.includes(w) || t.includes(thin(w)))) || ALONE.some(w => each.some(t => t === w));
}
