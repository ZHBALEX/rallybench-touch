// Is there anything private in the files that are about to be published? Run it before every publication, it ends with an error (exit code 1) when something is found.
//   node tools/check_release.mjs [folder] [words=.release-private] [max=25] [list=1]
// Looks into   texts, data packs, pictures (EXIF, XMP, text chunks), sounds and films, Blender files (also compressed ones), zip / npz / gz archives, names of files and folders.
// Looks for    home folders and other paths of a computer, logins, addresses in private networks, e-mail addresses, tokens and keys, places and owners in the data of cameras,
//              files that belong to one computer only (.DS_Store, __pycache__, .env …), numbers of accounts at the host, places marked TODO (release),
//              files that are too large for the host (max = MiB per file, list = 1 shows all metadata and web addresses too).
// The name of the user and of the computer it runs on are always searched. Names that must not even be mentioned here stand in .release-private (ignored by git), one per line:
//              a word (upper and lower case do not matter) or a /regular expression/. Without this file the tool says so and checks the rest.
// What .gitignore leaves out is not checked. A line of a text with "check_release: ok" in it is accepted.
import fs from 'fs'; import os from 'os'; import path from 'path'; import zlib from 'zlib'; import { Readable } from 'stream'; import { fileURLToPath } from 'url';

const args = process.argv.slice(2), opt = Object.fromEntries(args.filter(a => /^\w+=/.test(a)).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]));
const root = path.resolve(args.find(a => !/^\w+=/.test(a)) ?? '.'), home = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), MiB = 1 << 20;
if (!fs.existsSync(root)) { console.error('no such folder:', root); process.exit(2); }

// ---------------------------------------------------------------- what is private
const nobody = /^(shared|public|default|all users|users?|username|you|me|name|yourname|somebody|runner|root|\.+|~)$/i;
const inside = ([a, b]) => a === 10 || (a === 172 && b > 15 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b > 63 && b < 128);
const known = /^[A-Z]:[\\/]+(program(data)?\b|windows\b|users[\\/]+(public|default|user|you|name)\b)/i; // the same on every computer
const TLD = 'com|org|net|dev|app|info|edu|gov|xyz|(?!cc|cs|fs|gz|hh|js|md|mm|pl|ps|py|rs|sh|so|ts|vs)[a-z]{2}'; // any country, but no endings of source files
/** ok(match) = true: harmless. Rules marked with `runs` are safe enough for numbers and compressed data too, `only` = for nothing else.
 *  calm: numbers can look like an address by chance; in binary data the surroundings have to look like a text with at least this share of letters. */
const RULES = [
  { what: 'home folder', runs: true, re: /(?:\/Users\/|\/home\/|[A-Za-z]:(?:\\{1,2}|\/)Users(?:\\{1,2}|\/))([^\\/\s"'`<>:|?*$%{}(),;\x00]+)/g, ok: m => nobody.test(m[1]) },
  { what: 'folder of a computer', runs: true, re: /\/private\/(?:tmp|var)\/|\/var\/folders\/|\/tmp\/claude|\/Volumes\/[A-Za-z]|Application Support\/|Library\/(?:Caches|Containers|Logs)\//g },
  { what: 'path on a drive', re: /(?<![\w$.\\/:])[A-Z]:(?:\\{1,2}(?=[A-Za-z_]{3})|\/(?=[A-Z][a-z]{2}))[^\s"'`<>|?*,;)\x00]*/g, ok: m => known.test(m[0]) },
  { what: 'path on a drive', runs: true, only: true, calm: .4, re: /(?<![\w$.\\/:])[A-Z]:(?:\\{1,2}|\/)[A-Za-z_][\w .()-]{2,}(?:\\{1,2}|\/)[\w .()-]{3,}/g, ok: m => known.test(m[0]) },
  { what: 'network address', runs: true, calm: 0, re: /(?<![\w.])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?!\w|\.\d)/g, ok: m => { const n = m.slice(1, 5).map(Number); return n.some(v => v > 255) || !inside(n); } },
  { what: 'network address', re: /(?<![\w:])(?:fe80|f[cd][0-9a-f]{2})(?::[0-9a-f]{0,4}){2,7}(?![\w:])/gi },
  { what: 'address of a network card', re: /(?<![\w:-])[0-9a-f]{2}([:-])(?:[0-9a-f]{2}\1){4}[0-9a-f]{2}(?![\w:-])/gi },
  { what: 'name of a computer', runs: true, re: /(?<![\w.])(?:[A-Za-z0-9-]+\.)+(?:home\.arpa|localdomain)(?!\w)|(?:@|\/\/)[A-Za-z0-9-]+\.(?:local|lan)(?!\w)|(?<![\w.])[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+\.(?:local|lan)(?!\w)/g },
  { what: 'login', re: /(?<![\w.@/-])[A-Za-z_][\w.-]*@[A-Za-z0-9][\w.-]*:(?=[~/\w])/g, ok: m => /^git@(github|gitlab)\.com:/.test(m[0]) },
  { what: 'e-mail address', runs: true, calm: .5, re: new RegExp(`(?<![\\w.+-])[\\w.+-]{2,}@(?:[a-z0-9][a-z0-9-]*\\.)+(?:${TLD})(?![\\w-])`, 'gi'), ok: m => /@(example\.\w+|(.*\.)?noreply\.github\.com|hostname\.com)$|^(git|noreply|no-reply)@/i.test(m[0]) },
  { what: 'private key', runs: true, re: /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----/g },
  { what: 'token', runs: true, hide: true, re: /(?<![A-Za-z0-9_-])(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|glpat-[\w-]{18,}|sk-(?:ant-|proj-)?[A-Za-z0-9_-]{24,}|(?:AKIA|ASIA)[0-9A-Z]{16}|AIza[\w-]{35}|xox[abeoprs]-[\w-]{12,}|hf_[A-Za-z0-9]{30,}|npm_[A-Za-z0-9]{36}|rpa_[A-Za-z0-9]{30,}|vc[pkr]_[A-Za-z0-9]{24,}|dop_v1_[0-9a-f]{60,}|eyJ[\w-]{16,}\.eyJ[\w-]{16,}\.[\w-]{10,})/g },
  { what: 'token', hide: true, re: /(?:api[_-]?key|access[_-]?key|secret|auth[_-]?token|passw(?:or)?d|passphrase)["'`]?\s*[:=]\s*["'`]([^"'`\s]{8,})["'`]/gi, ok: m => /^(\$\{|<|process\.env|x{4,}|\*{4,}|\.{3})/i.test(m[1]) },
  { what: 'number of an account', hide: true, re: /(?:account|zone|database|namespace|preview_database)_id["']?\s*[:=]\s*["']([0-9a-f]{32}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})["']/gi, ok: m => /^[0-]+$/.test(m[1]) },
  { what: 'not finished', re: /TODO\(release\)[^\n]{0,80}|https:\/\/example\.invalid[^\s)"'>]*/g },
];
/** Names of this computer and the words of the local list. */
const WORDS = []; const word = (w, what) => { w = w.trim(); if (w) WORDS.push({ w, what, low: w.toLowerCase() }); };
const list = opt.words ? path.resolve(opt.words) : [path.join(root, '.release-private'), path.join(home, '.release-private')].find(f => fs.existsSync(f)) ?? '';
if (opt.words && !fs.existsSync(list)) { console.error('no such file:', list); process.exit(2); }
{ const me = os.userInfo().username, pc = os.hostname().replace(/\.(local|lan|home)$/, ''); if (me.length > 3 && !nobody.test(me)) word(me, 'name of the user'); if (pc.length > 5 && /[-\d]/.test(pc)) word(pc, 'name of this computer'); }
if (list) for (const l of fs.readFileSync(list, 'utf8').split(/\r?\n/)) { const t = l.trim(), m = /^\/(.+)\/([a-z]*)$/.exec(t); if (!t || t.startsWith('#')) continue; if (m) RULES.push({ what: 'on the private list', hide: true, runs: true, re: new RegExp(m[1], [...new Set(m[2] + 'g')].join('')) }); else word(t, 'on the private list'); }
/** Files that belong to one computer or one person. */
const OWN = /^(\.DS_Store|Thumbs\.db|desktop\.ini|\.env(\..+)?|\.netrc|\.npmrc|\.pypirc|id_(rsa|dsa|ecdsa|ed25519).*|.*\.(pem|key|p12|pfx|kdbx|pyc|pyo|swp|blend[1-9]\d*|log|bak|orig|tmp)|__pycache__|\.vscode|\.idea|\.claude|\.browsers\.json|\.dev\.vars(\..+)?|\.wrangler|\.release-private|.*~)$/i;

// ---------------------------------------------------------------- finds
const finds = new Map(), notes = new Map(), hosts = new Map(), seen = { files: 0, bytes: 0, unpacked: 0, texts: 0, pictures: 0, packs: 0, blends: 0, archives: 0, ignored: 0 };
const clean = s => s.replace(/[^\x20-\x7e\u00a0-\uffff]+/g, ' ').trim();
function find(what, file, where, text) { const list = finds.get(file) ?? finds.set(file, new Map()).get(file), key = what + '|' + text, old = list.get(key); if (old) old.n++; else list.set(key, { what, where, text, n: 1 }); }
const note = (file, text) => { if (text) (notes.get(file) ?? notes.set(file, new Set()).get(file)).add(clean(text).slice(0, 300)); };
const around = (s, i, n, hide) => { const t = s.slice(i, i + n), a = s.slice(Math.max(0, i - 24), i), b = s.slice(i + n, i + n + 24); return clean(a.slice(a.lastIndexOf('\n') + 1) + (hide ? t.slice(0, 4) + '…(hidden)' : t.slice(0, 160)) + b.split('\n')[0]); };

const calm = (t, i, n, letters) => { const w = t.slice(Math.max(0, i - 12), i + n + 12), odd = w.replace(/[\w .\/\\:@"'()-]/g, '').length; return odd <= w.length * .08 && w.replace(/[^A-Za-z]/g, '').length >= w.length * letters && (letters || /(^|[\s@"'=([]|:\/\/)$/.test(t.slice(0, i))) && (!letters || /[a-z]{3}/i.test(t.slice(i, i + n).replace(/^.*@/, ''))); };

/** A readable text of any length. */
function text(s, file, where = '', lines = true) {
  seen.texts++; const starts = []; const line = i => { if (!lines) return where; if (!starts.length) { starts.push(0); for (let k = s.indexOf('\n'); k >= 0; k = s.indexOf('\n', k + 1)) starts.push(k + 1); } let a = 0, b = starts.length; while (b - a > 1) { const m = (a + b) >> 1; if (starts[m] <= i) a = m; else b = m; } return `${where}${where ? ' ' : ''}line ${a + 1}`; };
  const accepted = i => { const a = s.lastIndexOf('\n', i) + 1, b = s.indexOf('\n', i); return b - a < 4000 && s.slice(a, b < 0 ? undefined : b).includes('check_release: ok'); };
  for (const r of RULES) { if (r.only) continue; r.re.lastIndex = 0; for (let m; (m = r.re.exec(s));) { if (!m[0]) { r.re.lastIndex++; continue; } if (r.ok?.(m) || accepted(m.index)) continue; find(r.what, file, line(m.index), around(s, m.index, m[0].length, r.hide)); } }
  const low = s.toLowerCase(); for (const w of WORDS) for (let i = low.indexOf(w.low); i >= 0; i = low.indexOf(w.low, i + w.low.length)) if (!accepted(i)) find(w.what, file, line(i), around(s, i, w.w.length));
  if (opt.list) for (const m of s.matchAll(/\bhttps?:\/\/([\w.-]+)/g)) (hosts.get(m[1]) ?? hosts.set(m[1], new Set()).get(m[1])).add(file);
}

/** Anything else, piece by piece: readable stretches (also with two or four bytes per letter) go through the safe rules, words are searched as bytes. */
class Bytes {
  static KEEP = 4096; rest = Buffer.alloc(0); done = 0;
  constructor(file, where) { this.file = file; this.where = where; }
  static needles = null;
  /** every way to write a word in bytes */
  static all() { return Bytes.needles ??= WORDS.flatMap(w => { const v = new Set([w.w, w.low, w.w.toUpperCase(), w.low[0].toUpperCase() + w.low.slice(1)]), l = [...v]; return l.flatMap(t => [Buffer.from(t, 'utf8'), Buffer.from(t, 'utf16le')]).map(b => ({ b, w, short: w.w.length < 6 })); }); }
  feed(chunk, last = false) {
    const b = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk, end = last ? b.length : Math.max(0, b.length - Bytes.KEEP), s = b.latin1Slice();
    const run = /[\x20-\x7e\t]{6,}|(?:[\x20-\x7e]\0){6,}|(?:[\x20-\x7e]\0{3}){6,}/g;
    for (let m; (m = run.exec(s));) { if (m.index >= end) break; const t = m[0].includes('\0') ? m[0].replaceAll('\0', '') : m[0]; if (!/[/\\@.\-_]/.test(t) && !RULES.some(r => r.what === 'on the private list')) continue; for (const r of RULES) { if (!r.runs) continue; r.re.lastIndex = 0; for (let h; (h = r.re.exec(t));) { if (!h[0]) { r.re.lastIndex++; continue; } if (!r.ok?.(h) && (r.calm === undefined || calm(t, h.index, h[0].length, r.calm))) find(r.what, this.file, this.where, around(t, h.index, h[0].length, r.hide)); } } }
    for (let i = s.search(/\/Users\/[\x80-\xff]/); i >= 0 && i < end; i = -1) find('home folder', this.file, this.where, clean(Buffer.from(s.slice(i, i + 60), 'latin1').toString('utf8')));
    for (const n of Bytes.all()) for (let i = b.indexOf(n.b); i >= 0 && i < end; i = b.indexOf(n.b, i + n.b.length)) { if (n.short && !/^[\x20-\x7e]{8,}$/.test(s.slice(Math.max(0, i - 3), i + n.b.length + 3))) continue; find(n.w.what, this.file, this.where, clean(b.subarray(Math.max(0, i - 24), i + n.b.length + 24).toString('utf8'))); }
    this.done += end; this.rest = last ? Buffer.alloc(0) : Buffer.from(b.subarray(end)); seen.unpacked += chunk.length;
  }
}
const bytes = (b, file, where) => { const s = new Bytes(file, where), step = 8 * MiB; for (let i = 0; i < b.length; i += step) s.feed(b.subarray(i, i + step), i + step >= b.length); };

// ---------------------------------------------------------------- kinds of files
const TAGS = { 0x10e: 'ImageDescription', 0x10f: 'Make', 0x110: 'Model', 0x131: 'Software', 0x132: 'DateTime', 0x13b: 'Artist', 0x13c: 'HostComputer', 0x8298: 'Copyright', 0x9286: 'UserComment', 0xa430: 'CameraOwnerName', 0xa431: 'BodySerialNumber', 0xa435: 'LensSerialNumber' }, OWNER = new Set([0x13b, 0x13c, 0xa430, 0xa431, 0xa435]);
/** EXIF block: where, with what and by whom a picture was taken. */
function exif(b, file) {
  const le = b[0] === 0x49, u16 = o => le ? b.readUInt16LE(o) : b.readUInt16BE(o), u32 = o => le ? b.readUInt32LE(o) : b.readUInt32BE(o), done = new Set();
  const block = o => { if (!o || done.has(o) || o + 2 > b.length) return; done.add(o); for (let i = 0, n = u16(o); i < n; i++) { const e = o + 2 + 12 * i; if (e + 12 > b.length) return; const tag = u16(e), type = u16(e + 2), size = ([0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8][type] ?? 0) * u32(e + 4), at = size > 4 ? u32(e + 8) : e + 8;
    if (tag === 0x8825) find('place where a picture was taken', file, 'EXIF', 'GPS data'); else if (tag === 0x8769) block(u32(e + 8)); else if (TAGS[tag] && at + size <= b.length) { const v = clean(b.toString('utf8', at, at + size)); if (!v) continue; note(file, `EXIF ${TAGS[tag]}: ${v}`); if (OWNER.has(tag)) find('owner of a picture', file, 'EXIF ' + TAGS[tag], v); } } };
  try { block(u32(4)); } catch { /* damaged: the search in the bytes still runs */ }
}
function png(b, file) {
  for (let o = 8; o + 12 <= b.length;) { const n = b.readUInt32BE(o), kind = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n); o += 12 + n;
    if (kind === 'eXIf') exif(d, file); else if (/^(tEXt|zTXt|iTXt)$/.test(kind)) {
      const z = d.indexOf(0), key = d.toString('latin1', 0, z); let v = ''; try { if (kind === 'tEXt') v = d.toString('latin1', z + 1); else if (kind === 'zTXt') v = zlib.inflateSync(d.subarray(z + 2)).toString('latin1'); else { const packed = d[z + 1], a = d.indexOf(0, z + 3), c = d.indexOf(0, a + 1), t = d.subarray(c + 1); v = (packed ? zlib.inflateSync(t) : t).toString('utf8'); } } catch { v = ''; }
      note(file, `${key}: ${v}`); text(v, file, `PNG text "${key}"`, false); if (/^host(name)?$/i.test(key) && v.trim()) find('name of a computer', file, `PNG text "${key}"`, clean(v)); }
    else if (!/^(IHDR|PLTE|IDAT|IEND|tRNS|gAMA|cHRM|sRGB|iCCP|pHYs|sBIT|bKGD|hIST|tIME|cICP|acTL|fcTL|fdAT)$/.test(kind)) note(file, `chunk ${kind}, ${n} bytes`); }
}
function jpeg(b, file) {
  for (let o = 2; o + 4 < b.length && b[o] === 255;) { const m = b[o + 1]; if (m === 0xda) break; const n = b.readUInt16BE(o + 2), d = b.subarray(o + 4, o + 2 + n); o += 2 + n;
    if (m === 0xe1 && d.toString('latin1', 0, 4) === 'Exif') exif(d.subarray(6), file); else if (m === 0xfe) { note(file, 'comment: ' + d.toString('utf8')); text(d.toString('utf8'), file, 'comment', false); } else if ((m >= 0xe1 && m <= 0xef && m !== 0xee && m !== 0xe2)) { note(file, `block APP${m - 0xe0}: ${d.toString('latin1', 0, 60)}`); text(d.toString('utf8'), file, `block APP${m - 0xe0}`, false); } }
}
/** AVIF, HEIC, MP4, MOV: names of the boxes; what is written in them is found by the search in the bytes. */
function boxes(b, file) {
  const deep = new Set(['moov', 'trak', 'mdia', 'udta', 'meta', 'ilst', 'iprp', 'iinf']); const walk = (o, end, level) => { for (; o + 8 <= end;) { let n = b.readUInt32BE(o), head = 8; const kind = b.toString('latin1', o + 4, o + 8); if (n === 1) { n = Number(b.readBigUInt64BE(o + 8)); head = 16; } if (n === 0) n = end - o; if (n < head || o + n > end + 8) return; const s = o + head;
    if (kind === 'infe') { const item = b.toString('latin1', s + 8, s + 12); if (/^(Exif|mime)$/.test(item)) { note(file, `item ${item}`); if (item === 'Exif') for (const sign of ['II*\0', 'MM\0*']) for (let e = b.indexOf(sign, 0, 'latin1'); e > 0; e = b.indexOf(sign, e + 1, 'latin1')) exif(b.subarray(e), file); } } else if (/^(uuid|loci|xyz |©xyz)$/.test(kind)) note(file, `box ${kind}`); if (kind === '\xa9xyz' || kind === 'loci') find('place where a film was taken', file, 'box ' + kind, clean(b.toString('latin1', s, Math.min(o + n, s + 60))));
    if (kind.startsWith('\xa9')) note(file, `${kind.slice(1)}: ${b.toString('utf8', s, o + n)}`); if (level < 7 && (deep.has(kind) || kind.startsWith('\xa9'))) walk(s + (kind === 'meta' && b.toString('latin1', s + 4, s + 8) !== 'hdlr' ? 4 : kind === 'iinf' ? 6 : 0), o + n, level + 1); o += n; } }; try { walk(0, b.length, 0); } catch { /* the bytes are searched anyway */ }
}
/** Data file of the game: the JSON head is a text, the arrays may hide one. */
function pack(b, file, where) {
  const n = b.readUInt32LE(4), head = b.toString('utf8', 8, 8 + n), h = JSON.parse(head); seen.packs++; text(head, file, `${where}head`, false);
  for (const [k, e] of Object.entries(h.arrays ?? {})) { let d = b.subarray(8 + n + e.offset, 8 + n + e.offset + e.bytes); if (e.codec !== 'raw') d = zlib.gunzipSync(d); bytes(d, file, `${where}array ${k}`); }
}
const start = (b, s) => b.toString('latin1', 0, s.length) === s;
function isText(b) { const n = Math.min(b.length, 65536); if (b.subarray(0, n).includes(0)) return false; try { new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, n), { stream: n < b.length }); return true; } catch { return false; } }

/** Content that is completely in memory. */
async function look(b, file, where = '') {
  const at = where ? where + ' ' : ''; if (start(b, 'VPK1')) return pack(b, file, at);
  try { // what programs and cameras have written about a picture, a sound or a film
  if (start(b, '\x89PNG')) { seen.pictures++; png(b, file); } else if (b[0] === 255 && b[1] === 0xd8) { seen.pictures++; jpeg(b, file); } else if (b.toString('latin1', 4, 8) === 'ftyp') { if (/^(avif|avis|mif1|heic|heix)$/.test(b.toString('latin1', 8, 12))) seen.pictures++; boxes(b, file); }
  else if (start(b, 'RIFF')) { if (b.toString('latin1', 8, 12) === 'WEBP') seen.pictures++; for (let o = 12; o + 8 <= b.length;) { const kind = b.toString('latin1', o, o + 4), n = b.readUInt32LE(o + 4), d = b.subarray(o + 8, o + 8 + n); if (kind === 'EXIF') exif(d.toString('latin1', 0, 4) === 'Exif' ? d.subarray(6) : d, file); else if (/^(LIST|bext|iXML|XMP |id3 )$/i.test(kind)) note(file, `${kind}: ${d.toString('latin1', 0, 200)}`); o += 8 + n + (n & 1); } }
  else if (start(b, 'v/1\x01')) seen.pictures++; // OpenEXR: the head is readable, the search in the bytes finds everything
  } catch { note(file, 'the metadata is damaged'); }
  if (b[0] === 0xff && b[1] === 0xfe) return text(b.toString('utf16le'), file, where);
  if (isText(b)) return text(b.toString('utf8'), file, where);
  if (isPacked(b)) return stream(Readable.from([b]), b, file, where);
  bytes(b, file, where);
}
const readable = s => s.toString('latin1', 0, 7) === 'BLENDER', isZstd = b => b.length > 4 && b.readUInt32LE(0) === 0xfd2fb528, isPacked = b => start(b, 'PK\x03\x04') || (b[0] === 0x1f && b[1] === 0x8b) || isZstd(b);
/** Archives and packed files; `s` = their bytes as a stream, `b` = the first bytes (or all). */
async function stream(s, b, file, where = '', all = null) {
  const at = where ? where + ' ' : ''; let z = null; if (b[0] === 0x1f && b[1] === 0x8b) z = zlib.createGunzip(); else if (isZstd(b)) { if (!zlib.createZstdDecompress) { find('cannot be checked', file, where, 'compressed with zstd: needs Node 22.15 or newer'); return; } z = zlib.createZstdDecompress({ chunkSize: 4 * MiB }); }
  if (z) { let first = true, scan = null; seen.archives++; s.on?.('error', e => z.destroy(e)); s.pipe(z); try { for await (const c of z) { if (first) { first = false; if (readable(c)) { seen.blends++; seen.archives--; } scan = new Bytes(file, at + (readable(c) ? 'inside of the Blender file' : 'unpacked')); } scan.feed(c); } scan?.feed(Buffer.alloc(0), true); } catch (e) { find('cannot be checked', file, where, e.message); } return; }
  if (start(b, 'PK\x03\x04')) return zip(all ?? b, file, at);
  const scan = new Bytes(file, where); if (readable(b)) { seen.blends++; scan.where = at + 'inside of the Blender file'; } for await (const c of s) scan.feed(c); scan.feed(Buffer.alloc(0), true);
}
/** zip and npz; `src` = content or path of the file. */
async function zip(src, file, at) {
  seen.archives++; const mem = Buffer.isBuffer(src), fd = mem ? 0 : fs.openSync(src, 'r'), size = mem ? src.length : fs.fstatSync(fd).size, get = (o, n) => { if (mem) return src.subarray(o, o + n); const b = Buffer.alloc(Math.min(n, size - o)); fs.readSync(fd, b, 0, b.length, o); return b; };
  try {
    const tail = get(Math.max(0, size - 66000), 66000), e = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1'); if (e < 0) { find('cannot be checked', file, at, 'damaged archive'); return; } let count = tail.readUInt16LE(e + 10), len = tail.readUInt32LE(e + 12), off = tail.readUInt32LE(e + 16);
    const l = tail.lastIndexOf('PK\x06\x07', undefined, 'latin1'); if (l >= 0 && (off === 0xffffffff || count === 0xffff)) { const r = get(Number(tail.readBigUInt64LE(l + 8)), 56); count = Number(r.readBigUInt64LE(32)); len = Number(r.readBigUInt64LE(40)); off = Number(r.readBigUInt64LE(48)); }
    const dir = get(off, len); let o = 0; for (let i = 0; i < count; i++) {
      const how = dir.readUInt16LE(o + 10), n = dir.readUInt16LE(o + 28), x = dir.readUInt16LE(o + 30), c = dir.readUInt16LE(o + 32), name = dir.toString('utf8', o + 46, o + 46 + n); let packed = dir.readUInt32LE(o + 20), plain = dir.readUInt32LE(o + 24), pos = dir.readUInt32LE(o + 42);
      for (let k = o + 46 + n, end = k + x; k + 4 <= end;) { const id = dir.readUInt16LE(k), m = dir.readUInt16LE(k + 2); if (id === 1) { let q = k + 4; const big = () => { const v = Number(dir.readBigUInt64LE(q)); q += 8; return v; }; if (plain === 0xffffffff) plain = big(); if (packed === 0xffffffff) packed = big(); if (pos === 0xffffffff) pos = big(); } k += 4 + m; } o += 46 + n + x + c;
      text(name, file, at + 'name in the archive', false); if (name.endsWith('/') || !packed) continue; const h = get(pos, 30), a = pos + 30 + h.readUInt16LE(26) + h.readUInt16LE(28); if (how !== 0 && how !== 8) { find('cannot be checked', file, at + name, 'packing method ' + how); continue; }
      if (plain < 64 * MiB) { const d = get(a, packed); await look(how ? zlib.inflateRawSync(d) : Buffer.from(d), file, at + name); continue; }
      const scan = new Bytes(file, at + name), raw = mem ? Readable.from([src.subarray(a, a + packed)]) : fs.createReadStream(src, { start: a, end: a + packed - 1, highWaterMark: 4 * MiB }); for await (const d of how ? raw.pipe(zlib.createInflateRaw({ chunkSize: 4 * MiB })) : raw) scan.feed(d); scan.feed(Buffer.alloc(0), true);
    }
  } finally { if (!mem) fs.closeSync(fd); }
}

// ---------------------------------------------------------------- which files
function ignoreRules(dir, base) {
  const f = path.join(dir, '.gitignore'); if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(l => l.trim() && !l.startsWith('#')).map(l => { l = l.trimEnd(); const no = l.startsWith('!'); if (no) l = l.slice(1); const only = l.endsWith('/'); if (only) l = l.slice(0, -1); const fixed = l.includes('/'); if (l.startsWith('/')) l = l.slice(1);
    const re = l.split(/(\*\*\/|\/\*\*|\*\*|\*|\?)/).map(t => ({ '**/': '(?:.*/)?', '/**': '/.*', '**': '.*', '*': '[^/]*', '?': '[^/]' })[t] ?? t.replace(/[.+^${}()|[\]\\]/g, '\\$&')).join(''); return { re: new RegExp((fixed ? '^' : '(?:^|/)') + re + '$'), no, only, base }; });
}
const files = [], folders = []; (function walk(dir, rules) {
  const rel = path.relative(root, dir).split(path.sep).join('/'); rules = [...rules, ...ignoreRules(dir, rel)];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const r = rel ? rel + '/' + e.name : e.name, f = path.join(dir, e.name), isDir = e.isDirectory(); if (e.name === '.git' || e.name === 'node_modules') continue;
    let out = false; for (const i of rules) { if (i.only && !isDir) continue; const p = i.base ? (r.startsWith(i.base + '/') ? r.slice(i.base.length + 1) : null) : r; if (p !== null && i.re.test(p)) out = !i.no; } if (out) { seen.ignored++; continue; }
    if (e.isSymbolicLink()) { const to = fs.readlinkSync(f); text(to, r, 'link to', false); if (path.isAbsolute(to) || !path.resolve(dir, to).startsWith(root + path.sep)) find('link that leaves the folder', r, '', to); continue; }
    if (OWN.test(e.name)) find('belongs to one computer', r, '', e.name); if (isDir) { folders.push(r); walk(f, rules); } else { const st = fs.statSync(f, { throwIfNoEntry: false }); if (st) files.push({ r, f, size: st.size }); }
  }
})(root, []);

const t0 = Date.now(), site = fs.existsSync(path.join(root, 'index.html')) && !fs.existsSync(path.join(root, 'package.json')), max = +(opt.max ?? (site ? 25 : 100)) * MiB;
text([...folders, ...files.map(x => x.r)].join('\n'), '(names of files and folders)', '', false); let big = 0; const gone = [], byName = new Map(files.map(x => [x.r, x.f]));
for (const { r, f, size } of files) {
  seen.files++; seen.bytes += size; big = Math.max(big, size); if (size > max) find('too large', r, '', `${(size / MiB).toFixed(1)} MiB, allowed are ${max / MiB}`); if (site && /\.map$/.test(r)) find('source map', r, '', 'shows the folders of the computer it was built on');
  const piece = /^(.+)\.(\d+)$/.exec(r); // tools/manifest.mjs cuts large files into pieces x.0, x.1 …: they are read together
  if (piece && byName.has(piece[1] + '.0')) { if (+piece[2]) continue; const all = []; for (let k = 0, q; (q = byName.get(`${piece[1]}.${k}`)); k++) all.push(fs.readFileSync(q)); try { await look(Buffer.concat(all), piece[1]); } catch (e) { find('cannot be checked', piece[1], '', e.message); } continue; }
  try { const fd = fs.openSync(f, 'r'), head = Buffer.alloc(Math.min(16, size)); fs.readSync(fd, head, 0, head.length, 0); fs.closeSync(fd); 
    if (isPacked(head) || readable(head) || size > 256 * MiB) await stream(fs.createReadStream(f, { highWaterMark: 4 * MiB }), head, r, '', f); else await look(fs.readFileSync(f), r); } catch (e) { if (fs.existsSync(f)) find('cannot be checked', r, '', e.message); else gone.push(r); } // gone = a temporary file of a program that is writing right now
}
if (site && files.length > 1000) find('too many files', '(whole folder)', '', `${files.length} files, more than 1,000 cannot be uploaded by hand to Cloudflare Pages`);

// ---------------------------------------------------------------- report
if (opt.list) { for (const [f, s] of notes) for (const t of s) console.log(`note  ${f}: ${t}`); for (const [h, s] of [...hosts].sort((a, b) => b[1].size - a[1].size)) console.log(`web   ${h}: ${[...s].slice(0, 4).join(', ')}${s.size > 4 ? ` and ${s.size - 4} more` : ''}`); }
let n = 0; for (const [f, l] of finds) { console.log(f); const all = [...l.values()]; for (const x of all) n += x.n; for (const x of all.slice(0, opt.list ? 200 : 8)) console.log(`   ${x.what}${x.where ? ` (${x.where})` : ''}: ${x.text}${x.n > 1 ? `   ×${x.n}` : ''}`); if (all.length > (opt.list ? 200 : 8)) console.log(`   … and ${all.length - (opt.list ? 200 : 8)} more kinds`); }
const MB = v => v >= 1e9 ? (v / 1e9).toFixed(2) + ' GB' : (v / 1e6).toFixed(1) + ' MB'; if (!list) console.log('Without a list of private words (.release-private): names that only you know were not searched.');
console.log(`${seen.files} files, ${MB(seen.bytes)}, largest ${(big / MiB).toFixed(1)} MiB: ${seen.pictures} pictures, ${seen.packs} data packs, ${seen.blends} Blender files, ${seen.archives} archives; ${seen.ignored} entries left out by .gitignore; ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (gone.length) console.log('disappeared during the check, run it again when nobody is writing: ' + gone.join(', '));
console.log(n ? `STOP: ${n} finds in ${finds.size} files. Do not publish this folder.` : 'Nothing private found.'); process.exitCode = n ? 1 : 0; // not process.exit(): Node 26 can hang there while it still compiles in the background
