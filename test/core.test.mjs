// Analytic checks on the mass properties. A box has a closed-form inertia tensor, so these are not
// "does it run" tests -- they are "is the number right" tests, which is the only kind worth having
// for a library whose whole purpose is that consumers should not have to get this right themselves.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { load, Machine, BgcfError, validate } from '../src/index.js';
import { partMassProps, inertiaFromCovariance, inertiaAboutCoM } from '../src/geometry.js';

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log(`  pass  ${name}`); }
  catch (e) { fail++; console.log(`  FAIL  ${name}\n        ${e.message.split('\n')[0]}`); }
}
const close = (a, b, tol, what) =>
  assert.ok(Math.abs(a - b) <= tol, `${what || ''} expected ${b}, got ${a} (tol ${tol})`);

// ---- a closed box, built here so the expected answer is known exactly ----
function boxMesh(w, h, d) {
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const F = [
    [[0, 0, 1],  [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
    [[0, 0, -1], [[hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]]],
    [[1, 0, 0],  [[hx, -hy, hz], [hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz]]],
    [[-1, 0, 0], [[-hx, -hy, -hz], [-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz]]],
    [[0, 1, 0],  [[-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz], [-hx, hy, -hz]]],
    [[0, -1, 0], [[-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]]],
  ];
  const pos = [], nrm = [], idx = [];
  for (const [n, vs] of F) {
    const b = pos.length / 3;
    for (const v of vs) { pos.push(...v); nrm.push(...n); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { pos, nrm, idx };
}
const I4 = (tx = 0, ty = 0, tz = 0, s = 1) => [s,0,0,0, 0,s,0,0, 0,0,s,0, tx,ty,tz,1];

console.log('\nmass properties, against closed-form answers');

t('unit cube volume is 1', () => {
  const m = boxMesh(1, 1, 1);
  const p = partMassProps(m.pos, m.idx, I4(), 1);
  close(p.volume, 1, 1e-9, 'volume');
});

t('unit cube of steel weighs 7850 kg', () => {
  const m = boxMesh(1, 1, 1);
  const p = partMassProps(m.pos, m.idx, I4(), 7850);
  close(p.mass, 7850, 1e-6, 'mass');
});

t('a transform that scales by 2 multiplies volume by 8', () => {
  const m = boxMesh(1, 1, 1);
  const p = partMassProps(m.pos, m.idx, I4(0, 0, 0, 2), 1);
  close(p.volume, 8, 1e-9, 'volume');
});

t('an inside-out cube still has positive mass', () => {
  const m = boxMesh(1, 1, 1);
  for (let i = 0; i < m.idx.length; i += 3) { const s = m.idx[i + 1]; m.idx[i + 1] = m.idx[i + 2]; m.idx[i + 2] = s; }
  const p = partMassProps(m.pos, m.idx, I4(), 1000);
  assert.equal(p.flipped, true, 'should be detected as flipped');
  close(p.mass, 1000, 1e-6, 'mass');
  close(p.centroid[1], 0, 1e-9, 'centroid y');
});

t('centroid follows the transform', () => {
  const m = boxMesh(1, 1, 1);
  const p = partMassProps(m.pos, m.idx, I4(3, -2, 0.5), 1);
  close(p.centroid[0], 3, 1e-9, 'cx'); close(p.centroid[1], -2, 1e-9, 'cy'); close(p.centroid[2], 0.5, 1e-9, 'cz');
});

t('cube inertia matches m(a2+b2)/12 on every axis', () => {
  // 2 x 3 x 4 box, density 1 -> m = 24. Ixx = m(h2+d2)/12, Iyy = m(w2+d2)/12, Izz = m(w2+h2)/12
  const w = 2, h = 3, d = 4, dens = 1;
  const mesh = boxMesh(w, h, d);
  const p = partMassProps(mesh.pos, mesh.idx, I4(), dens);
  const m = w * h * d * dens;
  const I = inertiaAboutCoM(inertiaFromCovariance(p.covariance), p.mass, p.centroid);
  close(I[0], m * (h * h + d * d) / 12, 1e-6, 'Ixx');
  close(I[4], m * (w * w + d * d) / 12, 1e-6, 'Iyy');
  close(I[8], m * (w * w + h * h) / 12, 1e-6, 'Izz');
  for (const off of [1, 2, 3, 5, 6, 7]) close(I[off], 0, 1e-6, 'off-diagonal');
});

t('inertia about the centre of mass is independent of where the box sits', () => {
  const mesh = boxMesh(2, 3, 4);
  const at = (tx, ty, tz) => {
    const p = partMassProps(mesh.pos, mesh.idx, I4(tx, ty, tz), 1);
    return inertiaAboutCoM(inertiaFromCovariance(p.covariance), p.mass, p.centroid);
  };
  const a = at(0, 0, 0), b = at(10, -4, 7);
  for (let i = 0; i < 9; i++) close(b[i], a[i], 1e-6, `component ${i}`);
});

t('two half-boxes equal one whole box', () => {
  // the same solid, split in two along x, must give the same mass and centre of mass
  const whole = boxMesh(2, 2, 2);
  const half = boxMesh(1, 2, 2);
  const w = partMassProps(whole.pos, whole.idx, I4(), 1000);
  const l = partMassProps(half.pos, half.idx, I4(-0.5, 0, 0), 1000);
  const r = partMassProps(half.pos, half.idx, I4(0.5, 0, 0), 1000);
  close(l.mass + r.mass, w.mass, 1e-6, 'mass');
  close((l.centroid[0] * l.mass + r.centroid[0] * r.mass) / (l.mass + r.mass), w.centroid[0], 1e-9, 'CoM x');
  const Iw = inertiaFromCovariance(w.covariance);
  const Is = inertiaFromCovariance(l.covariance.map((v, i) => v + r.covariance[i]));
  for (let i = 0; i < 9; i++) close(Is[i], Iw[i], 1e-6, `inertia ${i}`);
});

console.log('\nopen meshes -- the bug that only real data found');

// Every test above uses a CLOSED box, and closed geometry is translation-invariant whatever order you
// integrate and transform in. That is why they all passed while the library was wrong. Real files are
// full of open meshes: the shipped Robot Studio craft are made of them.
function openBoxMesh(w, h, d) {
  const m = boxMesh(w, h, d);
  // drop the last face (6 verts of index, 2 triangles) -> an open shell
  m.idx = m.idx.slice(0, m.idx.length - 6);
  return m;
}

t('an OPEN mesh weighs the same wherever it is placed', () => {
  const m = openBoxMesh(1, 1, 1);
  const near = partMassProps(m.pos, m.idx, I4(0, 0, 0), 1000);
  const far  = partMassProps(m.pos, m.idx, I4(50, -20, 33), 1000);
  close(far.volume, near.volume, 1e-9, 'volume must not depend on position');
  close(far.mass, near.mass, 1e-6, 'mass must not depend on position');
});

t('an OPEN mesh weighs the same under rotation plus translation', () => {
  const m = openBoxMesh(2, 1, 3);
  // 90 degrees about Y, then moved a long way
  const R = [0,0,-1,0, 0,1,0,0, 1,0,0,0, 17,4,-9,1];
  const a = partMassProps(m.pos, m.idx, I4(), 1000);
  const b = partMassProps(m.pos, m.idx, R, 1000);
  close(b.volume, a.volume, 1e-9, 'volume');
  close(b.mass, a.mass, 1e-6, 'mass');
});

t('two identical OPEN parts at mirrored positions have equal mass', () => {
  // this is exactly core-g-swm parts 1 and 3: same 3x3 basis, translation +x and -x.
  const m = openBoxMesh(1, 2, 1);
  const T = (tx) => [0,0.26,0,0, -0.26,0,0,0, 0,0,0.26,0, tx,0.247,-0.035,1];
  const left  = partMassProps(m.pos, m.idx, T(0.65), 7850);
  const right = partMassProps(m.pos, m.idx, T(-0.65), 7850);
  close(right.mass, left.mass, 1e-6, 'a part does not get heavier by being on the other side');
});

t('the OPEN-mesh centroid moves with the part, by exactly the translation', () => {
  const m = openBoxMesh(1, 1, 1);
  const a = partMassProps(m.pos, m.idx, I4(0, 0, 0), 1000);
  const b = partMassProps(m.pos, m.idx, I4(3, 5, -7), 1000);
  close(b.centroid[0] - a.centroid[0], 3, 1e-9, 'dx');
  close(b.centroid[1] - a.centroid[1], 5, 1e-9, 'dy');
  close(b.centroid[2] - a.centroid[2], -7, 1e-9, 'dz');
});

t('inertia about the CoM of an OPEN mesh is position-independent too', () => {
  const m = openBoxMesh(2, 3, 4);
  const at = (tx, ty, tz) => {
    const p = partMassProps(m.pos, m.idx, I4(tx, ty, tz), 1000);
    return inertiaAboutCoM(inertiaFromCovariance(p.covariance), p.mass, p.centroid);
  };
  const a = at(0, 0, 0), b = at(40, 12, -31);
  for (let i = 0; i < 9; i++) close(b[i], a[i], 1e-3, `component ${i}`);
});

t('a closed mesh is still exactly right after the rewrite', () => {
  // the transform-the-result path must agree with the closed-form answer, scaled and rotated
  const m = boxMesh(2, 3, 4);
  const R = [0,0,-1,0, 0,1,0,0, 1,0,0,0, 11,2,5,1];   // rotate 90 about Y, then move
  const p = partMassProps(m.pos, m.idx, R, 1000);
  close(p.volume, 24, 1e-9, 'volume survives rotation');
  close(p.mass, 24000, 1e-6, 'mass');
  const I = inertiaAboutCoM(inertiaFromCovariance(p.covariance), p.mass, p.centroid);
  // after a 90-degree turn about Y, the x and z extents swap: Ixx uses (h, w) not (h, d)
  const mm = 24000;
  close(I[0], mm * (3 * 3 + 2 * 2) / 12, 1e-3, 'Ixx after rotation');
  close(I[4], mm * (4 * 4 + 2 * 2) / 12, 1e-3, 'Iyy after rotation');
  close(I[8], mm * (4 * 4 + 3 * 3) / 12, 1e-3, 'Izz after rotation');
});

console.log('\nsection 3.1.2 -- fill');

t('fill scales mass linearly and leaves volume alone', () => {
  const mesh = boxMesh(1, 1, 1);
  const doc = n => ({
    format: 'battlegrounds-creation', version: 3,
    render: { materials: [{ albedo: [1, 1, 1], metal: 0, rough: 1, density: 7850 }],
              meshes: [mesh],
              parts: [{ mesh: 0, material: 0, transform: I4(0, 0.5, 0), fill: n }] },
  });
  const solid = load(doc(1), { strict: false });
  const shell = load(doc(0.05), { strict: false });
  close(solid.mass, 7850, 1e-6, 'solid');
  close(shell.mass, 392.5, 1e-6, 'shell');
  close(shell.volume, solid.volume, 1e-9, 'volume is unaffected by fill');
});

t('the 24-tonne mistake is reproducible and fixable', () => {
  const doc = JSON.parse(readFileSync('examples/red-raider.bgcf.json', 'utf8'));
  const fixed = load(doc);
  const naive = JSON.parse(JSON.stringify(doc));
  for (const p of naive.render.parts) delete p.fill;
  const wrong = load(naive, { strict: false });
  assert.ok(wrong.mass > 20000, `without fill the buggy should weigh over 20 t, got ${wrong.mass.toFixed(0)}`);
  assert.ok(fixed.mass > 800 && fixed.mass < 1400, `with fill it should be about a tonne, got ${fixed.mass.toFixed(0)}`);
  assert.ok(wrong.effectiveDensity > 2000 && fixed.effectiveDensity < 300);
});

console.log('\nthe digest');

t('wheelbase and track are measured along the machine, not along Z', () => {
  const m = load(JSON.parse(readFileSync('examples/red-raider.bgcf.json', 'utf8')));
  close(m.wheels.wheelbase, 2.10, 1e-6, 'wheelbase');
  close(m.wheels.track, 1.96, 1e-6, 'track');
  assert.equal(m.wheels.count, 4);
  assert.equal(m.wheels.driven, 4);
  assert.equal(m.wheels.steered, 2);
});

t('a machine facing X measures its wheelbase across X', () => {
  const doc = JSON.parse(readFileSync('examples/red-raider.bgcf.json', 'utf8'));
  doc.forward = [1, 0, 0];
  const m = load(doc, { strict: false });
  close(m.wheels.wheelbase, 1.96, 1e-6, 'wheelbase now follows X');
  close(m.wheels.track, 2.10, 1e-6, 'track now follows Z');
});

t('weapon mount and direction come out in world space', () => {
  const m = load(JSON.parse(readFileSync('examples/red-raider.bgcf.json', 'utf8')));
  assert.equal(m.weapons.length, 1);
  const w = m.weapons[0];
  assert.equal(w.class, 'cannon');
  close(w.mount[1], 1.07, 1e-9, 'mount y');
  close(w.dir[2], 1, 1e-9, 'dir z');
});

t('a rotor rotated by its part transform reports a world axis', () => {
  const mesh = boxMesh(1, 1, 1);
  // 90 degrees about Z: local +Y becomes world -X
  const T = [0,1,0,0, -1,0,0,0, 0,0,1,0, 0,0,0,1];
  const doc = { format: 'battlegrounds-creation', version: 3,
    render: { materials: [{ albedo: [1,1,1], metal: 0, rough: 1, density: 1000 }],
              meshes: [mesh],
              parts: [{ mesh: 0, material: 0, transform: T, fill: 0.5,
                        component: { type: 'rotor', radius: 1, axis: [0, 1, 0] } }] } };
  const m = load(doc, { strict: false });
  const ax = m.components[0].worldAxis;
  close(ax[0], -1, 1e-9, 'world axis x'); close(ax[1], 0, 1e-9, 'y');
  close(m.lift.discArea, Math.PI, 1e-9, 'disc area');
});

t('domain claims are cross-examined', () => {
  const doc = JSON.parse(readFileSync('examples/red-raider.bgcf.json', 'utf8'));
  const m = load(doc);
  assert.equal(m.supportsDomain('land'), true);
  assert.equal(m.supportsDomain('air'), false);
  assert.equal(m.supportsDomain('sub'), false);
  assert.equal(m.domainClaimsSupported, true);
  doc.domain = ['air'];
  assert.equal(load(doc, { strict: false }).domainClaimsSupported, false);
});

// A version 1 file, inline: a test must not depend on a sibling checkout being present.
// The `function` block is what version 1 was withdrawn for -- a producer grading its own machine.
const V1_DOC = {
  format: 'battlegrounds-creation', version: 1,
  function: { chassis: 'medium', drive: '4wd', power: 0.7 },
  render: { materials: [{ albedo: [1, 0, 0], metal: 0, rough: 1, density: 7850 }],
            meshes: [boxMesh(1, 1, 1)],
            parts: [{ mesh: 0, material: 0, transform: I4(0, 0.5, 0), fill: 0.1 }] },
};

console.log('\nloading');

t('strict mode throws on a v1 file, with the reason', () => {
  assert.throws(() => load(V1_DOC), e => e instanceof BgcfError && /withdrawn/.test(e.message));
});

t('non-strict mode returns a machine carrying its errors', () => {
  const m = load(V1_DOC, { strict: false });
  assert.ok(m.errors.length > 0);
  assert.ok(m instanceof Machine);
});

t('JSON text is accepted as well as an object', () => {
  const txt = readFileSync('examples/red-raider.bgcf.json', 'utf8');
  close(load(txt).mass, load(JSON.parse(txt)).mass, 1e-9, 'mass');
});

t('a machine with no components still loads and weighs something', () => {
  const m = load(JSON.parse(readFileSync('examples/minimal.bgcf.json', 'utf8')));
  assert.deepEqual(m.components, []);
  close(m.mass, 392.5, 1e-6, 'mass');
  assert.equal(m.wheels.count, 0);
  assert.equal(m.wheels.wheelbase, 0);
});

t('validate is re-entrant', () => {
  const doc = JSON.parse(readFileSync('examples/red-raider.bgcf.json', 'utf8'));
  const a = validate(doc), b = validate(doc);
  assert.deepEqual(a.errors, b.errors);
  assert.deepEqual(a.warnings, b.warnings);
  assert.equal(a.errors.length, 0);
});


// ---------------------------------------------------------------------------
console.log('\nstructure: bodies and joints (SPEC 5 and 6)');

// Three stacked boxes: a base that nothing moves, a turntable on a slew, an arm on a hinge.
// Each box is 1 m3 of 7850 kg/m3 steel at the fill given, so every mass below is known exactly.
function rig(over = {}) {
  const mesh = boxMesh(1, 1, 1);
  const doc = {
    format: 'battlegrounds-creation', version: 3,
    render: {
      materials: [{ albedo: [1, 1, 1], metal: 0, rough: 1, density: 7850 }],
      meshes: [mesh],
      parts: [
        { mesh: 0, material: 0, transform: I4(0, 0.5, 0), fill: 0.10 },   // 785 kg
        { mesh: 0, material: 0, transform: I4(0, 1.5, 0), fill: 0.02 },   // 157 kg
        { mesh: 0, material: 0, transform: I4(0, 2.5, 0), fill: 0.04 },   // 314 kg
      ],
    },
    bodies: [{ parts: [0], name: 'base' }, { parts: [1] }, { parts: [2] }],
    joints: [
      { id: 'j0-slew',  type: 'slew',  body: 1, base: 0, label: 'Slew',
        axis: [0, 1, 0], pivot: [0, 1, 0] },
      { id: 'j1-hinge', type: 'hinge', body: 2, base: 1, label: 'Lift',
        axis: [0, 0, 1], pivot: [0, 2, 0], min: -0.2, max: 1.4 },
    ],
  };
  return Object.assign(doc, over);
}

t('a valid rig has no errors', () => {
  assert.deepEqual(validate(rig()).errors, []);
});

t('per-body mass is computed, and the bodies sum to the machine', () => {
  const m = load(rig());
  assert.equal(m.bodies.length, 3);
  close(m.bodies[0].mass, 785, 1e-6, 'base');
  close(m.bodies[1].mass, 157, 1e-6, 'turntable');
  close(m.bodies[2].mass, 314, 1e-6, 'arm');
  close(m.bodies.reduce((a, b) => a + b.mass, 0), m.mass, 1e-9, 'sum of bodies');
});

t('the fixed frame is found by elimination, not declared', () => {
  const m = load(rig());
  assert.deepEqual(m.fixedFrame, [0]);
  assert.ok(!('root' in m.doc), 'a root must not be stated in the file');
});

t('an absent limit reads as unknown, not as zero', () => {
  const m = load(rig());
  const slew = m.joints.find(j => j.id === 'j0-slew');
  assert.equal(slew.min, null);
  assert.equal(slew.max, null);
  const lift = m.joints.find(j => j.id === 'j1-hinge');
  close(lift.min, -0.2, 1e-12, 'min');
  close(lift.max, 1.4, 1e-12, 'max');
});

t('controls are the distinct labels a consumer would put a control on', () => {
  const m = load(rig());
  assert.deepEqual(m.controls.map(c => c.label), ['Slew', 'Lift']);
});

t('joints sharing a label are one control, because they move as one', () => {
  const d = rig();
  d.bodies.push({ parts: [] });                       // a second ram on the same motion
  d.bodies[3].parts = [];
  d.joints.push({ id: 'j2-hinge', type: 'hinge', body: 2, base: 1, label: 'Lift',
                  axis: [0, 0, 1], pivot: [0, 2, 0], min: -0.2, max: 1.4 });
  const m = load(d, { strict: false });
  const lift = m.controls.filter(c => c.label === 'Lift');
  assert.equal(lift.length, 1, 'two joints labelled Lift must be one control');
  assert.equal(lift[0].joints.length, 2);
});

t('a follower is not given a control of its own', () => {
  const d = rig();
  d.joints.push({ id: 'j2-follower', type: 'follower', body: 2, base: 1, label: 'Link',
                  ends: [0, 2] });
  const m = load(d, { strict: false });
  assert.ok(!m.controls.some(c => c.label === 'Link'), 'a follower is carried, not driven');
});

t('bodies absent means one implicit rigid body (SPEC 5.1)', () => {
  const d = rig();
  delete d.bodies; delete d.joints;
  const m = load(d);
  assert.deepEqual(m.errors, []);
  assert.deepEqual(m.joints, []);
  assert.deepEqual(m.controls, []);
});

// ---- the structural faults. Each of these must be caught, or the check is decoration. ----
const faults = {
  'a part in two bodies':      d => { d.bodies[1].parts.push(0); },
  'a part in no body':         d => { d.bodies[2].parts = []; },
  'a body driven twice':       d => { d.joints.push({ id: 'jx', type: 'hinge', body: 2, base: 0,
                                        axis: [0, 0, 1], pivot: [0, 2, 0], min: 0, max: 1 }); },
  'joints without bodies':     d => { delete d.bodies; },
  'a joint against itself':    d => { d.joints[0].base = d.joints[0].body; },
  'a body that does not exist':d => { d.joints[0].body = 9; },
  'a part that does not exist':d => { d.bodies[0].parts = [9]; },
  'animate, removed in v3':    d => { d.render.parts[0].animate = { type: 'spin', rate: 2 }; },
  'a version 2 file':          d => { d.version = 2; },
  'no fixed frame at all':     d => { d.joints.push({ id: 'jy', type: 'hinge', body: 0, base: 2,
                                        axis: [0, 0, 1], pivot: [0, 0, 0], min: 0, max: 1 }); },
};
for (const [what, bend] of Object.entries(faults)) {
  t(`rejects ${what}`, () => {
    const d = rig(); bend(d);
    const { errors } = validate(d);
    assert.ok(errors.length > 0, `${what} produced no error, so that check is dead`);
  });
}

console.log(`\ncore: ${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
