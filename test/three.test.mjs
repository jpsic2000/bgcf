// The Three.js adapter, against a real vendored three build -- which is also how Contraption
// Battlegrounds consumes it (an import map pointing at ./vendor/three.module.js, not node_modules).
// That is the reason toThree() takes THREE as an argument rather than only importing it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { toThree, dispose } from '../src/three.js';
import { load } from '../src/index.js';

// three is an optional peer dependency, so this suite finds it or stands down. Order: an explicit
// THREE_PATH, a vendored build beside the package, then the installed module.
const VENDOR = process.env.THREE_PATH || null;

let pass = 0, fail = 0;
async function t(name, fn) {
  try { await fn(); pass++; console.log(`  pass  ${name}`); }
  catch (e) { fail++; console.log(`  FAIL  ${name}\n        ${String(e.message).split('\n')[0]}`); }
}
const close = (a, b, tol, what) =>
  assert.ok(Math.abs(a - b) <= tol, `${what || ''} expected ${b}, got ${a}`);

let THREE = null, how = '';
for (const attempt of [
  VENDOR && [() => import(pathToFileURL(VENDOR).href), `THREE_PATH ${VENDOR}`],
  [() => import(new URL('../vendor/three.module.js', import.meta.url).href), 'vendored build'],
  [() => import('three'), 'installed module'],
].filter(Boolean)) {
  try { THREE = await attempt[0](); how = attempt[1]; break; } catch { /* try the next */ }
}
if (!THREE) {
  console.log('\nthree adapter: SKIPPED -- three is an optional peer dependency and was not found.');
  console.log('  install it (npm i -D three), vendor it at vendor/three.module.js, or set THREE_PATH.');
  process.exit(0);
}
console.log(`\nthree ${THREE.REVISION}, ${how}`);

const doc = JSON.parse(readFileSync('examples/red-raider.bgcf.json', 'utf8'));

await t('builds one mesh per part', async () => {
  const g = await toThree(doc, { THREE });
  assert.equal(g.children.length, doc.render.parts.length);
  assert.ok(g.isGroup, 'should be a Group');
});

await t('shares geometry by index, as the file does (section 1.4)', async () => {
  const g = await toThree(doc, { THREE });
  const geos = new Set(g.children.map(c => c.geometry));
  assert.equal(geos.size, doc.render.meshes.length,
    `${doc.render.meshes.length} meshes should make ${doc.render.meshes.length} geometries, made ${geos.size}`);
  // the four wheels all point at mesh 1, so they must share one geometry object
  const wheels = g.children.filter(c => c.userData.bgcf.component && c.userData.bgcf.component.type === 'wheel');
  assert.equal(wheels.length, 4);
  assert.equal(new Set(wheels.map(w => w.geometry)).size, 1, 'four wheels, one geometry');
});

await t('shares materials by index', async () => {
  const g = await toThree(doc, { THREE });
  assert.equal(new Set(g.children.map(c => c.material)).size, doc.render.materials.length);
});

await t('applies the transform as a matrix, so world positions are right', async () => {
  const g = await toThree(doc, { THREE });
  g.updateMatrixWorld(true);
  const wheels = g.children.filter(c => c.userData.bgcf.component?.type === 'wheel');
  const v = new THREE.Vector3();
  const xs = wheels.map(w => { w.getWorldPosition(v); return v.x; }).sort((a, b) => a - b);
  close(xs[0], -0.98, 1e-6, 'left wheels x');
  close(xs[3],  0.98, 1e-6, 'right wheels x');
  const zs = wheels.map(w => { w.getWorldPosition(v); return v.z; }).sort((a, b) => a - b);
  close(zs[3] - zs[0], 2.10, 1e-6, 'wheelbase in world space');
});

await t('non-uniform scale survives (no decompose)', async () => {
  const d2 = JSON.parse(JSON.stringify(doc));
  d2.render.parts[0].transform = [2,0,0,0, 0,0.5,0,0, 0,0,3,0, 0,0.62,0,1];
  const g = await toThree(d2, { THREE, strict: false });
  g.updateMatrixWorld(true);
  const s = new THREE.Vector3();
  g.children[0].matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
  close(s.x, 2, 1e-6, 'scale x'); close(s.y, 0.5, 1e-6, 'scale y'); close(s.z, 3, 1e-6, 'scale z');
});

await t('albedo is treated as linear, not sRGB', async () => {
  const g = await toThree(doc, { THREE });
  // material 0 albedo is [0.62, 0.09, 0.08] linear; the Color must hold those values, not a
  // gamma-decoded version of them
  const c = g.children[0].material.color;
  close(c.r, 0.62, 1e-4, 'r'); close(c.g, 0.09, 1e-4, 'g'); close(c.b, 0.08, 1e-4, 'b');
});

await t('index buffer width follows vertex count', async () => {
  const g = await toThree(doc, { THREE });
  for (const c of g.children) {
    const n = c.geometry.getAttribute('position').count;
    const arr = c.geometry.getIndex().array;
    assert.ok(n > 65535 ? arr instanceof Uint32Array : arr instanceof Uint16Array,
      `${n} vertices got ${arr.constructor.name}`);
  }
});

await t('component and animate data ride along on each mesh', async () => {
  const g = await toThree(doc, { THREE });
  const w = g.children[1];
  assert.equal(w.userData.bgcf.part, 1);
  assert.equal(w.userData.bgcf.component.type, 'wheel');
  close(w.userData.bgcf.component.radius, 0.42, 1e-9, 'radius');
  assert.equal(g.children[0].userData.bgcf.component, null, 'structure carries a null component');
});

await t('the machine is attached to the group', async () => {
  const g = await toThree(doc, { THREE });
  const m = g.userData.machine;
  close(m.mass, 1053.4, 0.1, 'mass');
  assert.equal(m.wheels.count, 4);
});

await t('an already-loaded Machine can be passed straight in', async () => {
  const m = load(doc);
  const g = await toThree(m, { THREE });
  assert.equal(g.userData.machine, m, 'should reuse the same Machine, not reparse');
});

await t('geometry normals come through unchanged', async () => {
  const g = await toThree(doc, { THREE });
  const n = g.children[0].geometry.getAttribute('normal');
  assert.equal(n.count, doc.render.meshes[0].nrm.length / 3);
  close(Math.hypot(n.getX(0), n.getY(0), n.getZ(0)), 1, 1e-5, 'normal length');
});

await t('dispose releases every geometry and material exactly once', async () => {
  const g = await toThree(doc, { THREE });
  // geometries are SHARED, so listeners must go on the unique objects. Registering per mesh counts
  // one dispose of the wheel geometry four times.
  const geos = new Set(g.children.map(c => c.geometry));
  const mats = new Set(g.children.map(c => c.material));
  const counts = new Map();
  for (const o of [...geos, ...mats]) {
    counts.set(o, 0);
    o.addEventListener('dispose', () => counts.set(o, counts.get(o) + 1));
  }
  dispose(g);
  assert.equal(geos.size, doc.render.meshes.length);
  assert.equal(mats.size, doc.render.materials.length);
  for (const [o, n] of counts)
    assert.equal(n, 1, `${o.name || o.type} disposed ${n} times, expected exactly 1`);
});

await t('a v1 file is refused before anything is built', async () => {
  const v1 = { format: 'battlegrounds-creation', version: 1,
    function: { chassis: 'medium', drive: '4wd' },
    render: { materials: [{ albedo: [1, 0, 0], metal: 0, rough: 1, density: 7850 }],
              meshes: [doc.render.meshes[0]],
              parts: [{ mesh: 0, material: 0, transform: doc.render.parts[0].transform, fill: 0.1 }] } };
  await assert.rejects(() => toThree(v1, { THREE }), /withdrawn/);
});

await t('a helpful error when three cannot be found and none was passed', async () => {
  await assert.rejects(() => toThree(doc, {}), /toThree\(doc, \{ THREE \}\)/);
});

console.log(`\nthree adapter: ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
