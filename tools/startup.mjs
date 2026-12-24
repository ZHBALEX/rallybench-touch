// Build an explicit transfer plan for each device. Renderers always ask for
// canonical paths. A physical file can provide several read-only byte ranges.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
const root = resolve('dist/assets');
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json')));
const index = new Map(manifest.files.map(q => [q.path, q]));
// Clients with a cached copy of the old JS prefetch everything listed in
// manifest.json. Keep their file list intact across the release.
const stream = manifest.files.filter(q => q.path.startsWith('stage/stream/'));
if (stream.length !== 22) throw Error('Incomplete stream build');
manifest.files = manifest.files.filter(({path}) => !/^(mobile|shared|stage\/stream)\//.test(path));
writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest));
mkdirSync(join(root,'bundles'), { recursive: true });

function plan(mobile) {
  const items = [], groups = new Map();
  for (const original of manifest.files) {
    const name = original.path;
    if (/^ui\//.test(name) || name === 'veg/veg-mobile.pack' || name === 'car/ground_ao.avif') continue;
    const variant = mobile && index.get(name === 'veg/veg.pack' ? 'veg/veg-mobile.pack' : 'mobile/' + name);
    const asset = variant || index.get('shared/' + name) || original;
    if (mobile && name.endsWith('.avif') && /^(car\/(cabin|driver|exterior|wheel)_|rain\/wiper_|stage\/props_)/.test(name)) {
      const key = name.split('_')[0].replace('/','-') + (/_(prt|ind)\d/.test(name) ? '-light' : '');
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push([name, asset]);
    } else {
      items.push(asset === original ? asset : { ...asset, name });
    }
  }
  for (const [key, group] of groups) {
    const members = {}, buffers = [];
    let bytes = 0;
    for (const [name, asset] of group) {
      if (asset.parts || asset.bytes > 5e6) throw new Error('Unsuited to texture bundle: ' + name);
      members[name] = [bytes, asset.bytes];
      buffers.push(readFileSync(join(root, asset.path)));
      bytes += asset.bytes;
    }
    const data = Buffer.concat(buffers), path = 'bundles/' + key + '.bin';
    if (bytes !== data.length) throw new Error('Invalid texture bundle: ' + key);
    const hash = createHash('sha256').update(data).digest('hex').slice(0,12);
    writeFileSync(join(root, path), data);
    items.push({ path, hash, bytes, members });
  }
  const mb = (items.reduce((sum,q) => sum + q.bytes, 0) / 1e6).toFixed(2);
  console.log(mobile ? 'Mobile' : 'Desktop', mb + ' MB including damage,', items.length, 'assets');
  return items;
}

writeFileSync(join(root, 'boot.json'), JSON.stringify({
  part: manifest.part, mobile: plan(true), desktop: plan(false), stream
}));
