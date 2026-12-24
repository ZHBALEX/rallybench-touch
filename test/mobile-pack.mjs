// After the static build, verify each retained LOD against its source triangles.
// Meshoptimizer can rotate a triangle's first vertex while preserving winding.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {parsePack} from '../src/core/pack.ts';

async function geometry(path) {
  const pack = parsePack(readFileSync(path));
  const [vertices, indices] = await Promise.all([pack.get('vb'), pack.get('ib')]);
  return {models:pack.meta.variants, vertices, indices};
}
const original = await geometry('public/assets/veg/veg.pack');
const compact = await geometry('dist/assets/veg/veg-mobile.pack');
assert.deepEqual(Object.keys(compact.models), Object.keys(original.models));
const stride = 20;
function matches(a,b) {
  const vx = original.indices[a] * stride, vy = compact.indices[b] * stride;
  assert.ok(vx < original.vertices.length && vy < compact.vertices.length);
  for(let k=0;k<stride;k++) if(original.vertices[vx+k] !== compact.vertices[vy+k]) return false;
  return true;
}
let count = 0;
for (const [name, model] of Object.entries(compact.models)) {
  assert.equal(model.lods[0].parts.length, 0);
  assert.equal(model.lods.length, original.models[name].lods.length);
  for(let i=1;i<model.lods.length;i++) {
    const a = original.models[name].lods[i], b = model.lods[i];
    assert.equal(b.parts.length, a.parts.length);
    for(const [j,part] of b.parts.entries()) {
      const other = a.parts[j];
      assert.equal(part.count, other.count);
      assert.equal(part.mat, other.mat);
      for(let k=0;k<part.count;k+=3) {
        const x = other.first+k, y = part.first+k;
        assert.ok([0,1,2].some(r=>matches(x,y+r) && matches(x+1,y+(r+1)%3) && matches(x+2,y+(r+2)%3)), name);
        count++;
      }
    }
  }
}
assert.equal(3*count,compact.indices.length);
console.log(count,'mobile triangles verified');
