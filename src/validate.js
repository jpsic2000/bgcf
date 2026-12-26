// BGCF v3 validation. No dependencies.
//
// A JSON Schema can describe the shape of a file but not whether it is coherent: whether a part points
// at a mesh that exists, whether a normal array matches its positions, whether an index is inside the
// vertex buffer. Those are the faults that actually break a consumer, so they live here.
//
// Version 2 added the checks that removing the `function` block made possible: capability is no longer
// asserted, so it can be cross-examined. Version 3 adds the structural checks that `bodies` and
// `joints` made possible -- whether the partition is complete, whether a body is driven twice, and
// whether the machine has anything fixed to hang from.
//
// validate(doc) -> { errors: string[], warnings: string[], info: {...}|null }

const isNum = v => typeof v === 'number' && Number.isFinite(v);
const isVec = (v, n) => Array.isArray(v) && v.length === n && v.every(isNum);
const isBool = v => typeof v === 'boolean';
const near  = (a, b, t) => Math.abs(a - b) <= t;

// ---------------------------------------------------------------------------
// The component vocabulary, as data. SPEC v2 section 4.1.
//   req  -- fields that must be present, with their check
//   opt  -- fields that may be present, with their check
// A type not in this table and containing no colon is an error, not an extension: see section 4.3.
// ---------------------------------------------------------------------------
const POS_NUM = ['a positive number', v => isNum(v) && v > 0];
const VEC3    = ['3 numbers',         v => isVec(v, 3)];
const BOOL    = ['true or false',     isBool];
const RGB     = ['3 numbers 0-1',     v => isVec(v, 3) && v.every(c => c >= 0 && c <= 1)];
const STR     = ['a non-empty string', v => typeof v === 'string' && v.length > 0];

const COMPONENTS = {
  wheel:    { req: { radius: POS_NUM },
              opt: { driven: BOOL, steered: BOOL,
                     tread: ['"tyre" or "track"', v => v === 'tyre' || v === 'track'] } },
  rotor:    { req: { radius: POS_NUM, axis: VEC3 }, opt: {} },
  wing:     { req: { area: POS_NUM },               opt: { axis: VEC3 } },
  control:  { req: { axis: ['"pitch", "roll" or "yaw"',
                            v => ['pitch', 'roll', 'yaw'].includes(v)] },
              opt: { area: POS_NUM } },
  thruster: { req: { axis: VEC3 },                  opt: { area: POS_NUM } },
  weapon:   { req: { class: STR, dir: VEC3 },       opt: { colour: RGB, name: STR } },
  buoyancy: { req: {},                              opt: { volume: POS_NUM } },
  armour:   { req: {},                              opt: {} },
};

// Which components could plausibly support each domain. SPEC v2 section 5.
const DOMAIN_NEEDS = {
  land: { any: ['wheel'] },
  air:  { any: ['rotor', 'wing', 'thruster'] },
  sea:  { all: ['buoyancy'], any: ['rotor', 'thruster', 'wheel'] },
  sub:  { all: ['buoyancy'], any: ['rotor', 'thruster'] },
};

const DOMAINS = ['land', 'air', 'sea', 'sub'];

// ---------------------------------------------------------------------------
// Geometry. SPEC v2 section 3.1.1 -- all three corrections were found by running this against real
// files, and each of them changes the answer by a lot.
// ---------------------------------------------------------------------------

// Signed volume by the divergence theorem over a triangle soup. The sign tells us about winding;
// the magnitude is what mass is computed from.
function meshVolume(pos, idx) {
  let v = 0;
  for (let i = 0; i + 2 < idx.length; i += 3) {
    const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
    v += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  return v / 6;
}

// A part transform may scale its mesh. Volume scales by the absolute determinant of the upper-left
// 3x3 basis; omitting this is the easiest way to get a mass wrong by an order of magnitude.
function basisDet(T) {
  const a = [T[0], T[1], T[2]], b = [T[4], T[5], T[6]], c = [T[8], T[9], T[10]];
  return Math.abs(
    a[0] * (b[1] * c[2] - b[2] * c[1]) -
    a[1] * (b[0] * c[2] - b[2] * c[0]) +
    a[2] * (b[0] * c[1] - b[1] * c[0])
  );
}

function worldBounds(r) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const pt of r.parts) {
    const m = r.meshes[pt.mesh], T = pt.transform;
    if (!m || !Array.isArray(m.pos) || !isVec(T, 16)) continue;
    for (let i = 0; i + 2 < m.pos.length; i += 3) {
      const x = m.pos[i], y = m.pos[i + 1], z = m.pos[i + 2];
      const wx = T[0] * x + T[4] * y + T[8] * z + T[12];
      const wy = T[1] * x + T[5] * y + T[9] * z + T[13];
      const wz = T[2] * x + T[6] * y + T[10] * z + T[14];
      const w = [wx, wy, wz];
      for (let a = 0; a < 3; a++) { if (w[a] < min[a]) min[a] = w[a]; if (w[a] > max[a]) max[a] = w[a]; }
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

// ---------------------------------------------------------------------------

export function validate(doc) {
  const E = [], W = [];
  const err  = (p, m) => E.push(`${p}: ${m}`);
  const warn = (p, m) => W.push(`${p}: ${m}`);

  if (doc.format !== 'battlegrounds-creation') err('format', `must be "battlegrounds-creation", got ${JSON.stringify(doc.format)}`);
  if (!Number.isInteger(doc.version)) err('version', 'must be an integer');
  else if (doc.version === 1) err('version', 'is 1. Version 1 is withdrawn, not deprecated: its `function` block states producer-relative figures that cannot be read by anyone else. Re-export as version 3.');
  else if (doc.version === 2) err('version', 'is 2. Version 2 is withdrawn: it cannot say that any part of a machine moves, and its exporter discarded the grouping that says which meshes are one object. Re-export as version 3; see SPEC 0.4.');
  else if (doc.version !== 3) warn('version', `is ${doc.version}; this validator knows version 3`);

  if ('function' in doc) err('function', 'was removed in version 2. Declare components on parts (section 4) and material density (section 3.1.1) instead; chassis and drive are derived from those, and mass is computed from geometry.');
  if ('role' in doc) warn('role', 'is not a root field');

  const r = doc.render;
  if (!r || typeof r !== 'object') { err('render', 'missing'); return { errors: E, warnings: W, info: null }; }
  for (const k of ['materials', 'meshes', 'parts'])
    if (!Array.isArray(r[k]) || r[k].length === 0) err(`render.${k}`, 'must be a non-empty array');
  if (E.length) return { errors: E, warnings: W, info: null };

  // ---- materials ----
  r.materials.forEach((m, i) => {
    const p = `render.materials[${i}]`;
    if (!isVec(m.albedo, 3)) err(p + '.albedo', 'must be 3 numbers');
    else if (m.albedo.some(c => c < 0 || c > 1)) warn(p + '.albedo', 'outside 0-1; albedo is linear RGB');
    for (const k of ['metal', 'rough'])
      if (!isNum(m[k])) err(`${p}.${k}`, 'must be a number');
      else if (m[k] < 0 || m[k] > 1) warn(`${p}.${k}`, 'outside 0-1');
    if (m.emit !== undefined && !isVec(m.emit, 3)) err(p + '.emit', 'must be 3 numbers');
    if (m.alpha !== undefined && !isNum(m.alpha)) err(p + '.alpha', 'must be a number');
    if (m.density === undefined)
      warn(p + '.density', 'absent, so mass will be computed at the 1000 kg/m3 default');
    else if (!isNum(m.density) || m.density <= 0) err(p + '.density', 'must be a positive number (kg/m3)');
    else if (m.density < 10 || m.density > 25000)
      warn(p + '.density', `${m.density} kg/m3 is outside anything physical (foam 50 .. lead 11340)`);
  });

  // ---- meshes ----
  const vcount = [], mvol = [];
  r.meshes.forEach((m, i) => {
    const p = `render.meshes[${i}]`;
    for (const k of ['pos', 'nrm', 'idx'])
      if (!Array.isArray(m[k])) err(`${p}.${k}`, 'must be an array');
    if (!Array.isArray(m.pos) || !Array.isArray(m.nrm) || !Array.isArray(m.idx)) { vcount.push(0); mvol.push(0); return; }
    if (m.pos.length % 3) err(p + '.pos', `length ${m.pos.length} is not a multiple of 3`);
    if (m.nrm.length !== m.pos.length)
      err(p + '.nrm', `length ${m.nrm.length} does not match pos length ${m.pos.length}`);
    if (m.idx.length % 3) err(p + '.idx', `length ${m.idx.length} is not a multiple of 3`);
    const n = m.pos.length / 3; vcount.push(n);
    let worst = -1;
    for (const v of m.idx) if (!Number.isInteger(v) || v < 0 || v >= n) { worst = v; break; }
    if (worst !== -1) { err(p + '.idx', `index ${worst} is outside the ${n} vertices in pos`); mvol.push(0); return; }
    const V = meshVolume(m.pos, m.idx);
    mvol.push(V);
    // Winding. Note we do NOT test closure by pairing index edges: hard-edged normals duplicate
    // vertices at every seam, so that test fails on essentially every real file.
    if (V < 0 && Math.abs(V) > 1e-6)
      warn(p, `is wound inside out (signed volume ${V.toFixed(4)} m3). Consumers must take the magnitude, or this part will subtract mass.`);
  });
  if (E.length) return { errors: E, warnings: W, info: null };

  // ---- parts: the cross-references, and the components ----
  const tally = Object.create(null);
  const bump = t => { tally[t] = (tally[t] || 0) + 1; };
  let mass = 0, solid = 0, noMeshVol = 0;

  r.parts.forEach((pt, i) => {
    const p = `render.parts[${i}]`;
    const meshOK = Number.isInteger(pt.mesh) && pt.mesh >= 0 && pt.mesh < r.meshes.length;
    const matOK  = Number.isInteger(pt.material) && pt.material >= 0 && pt.material < r.materials.length;
    if (!meshOK) err(p + '.mesh', `${pt.mesh} is not an index into render.meshes (0..${r.meshes.length - 1})`);
    if (!matOK)  err(p + '.material', `${pt.material} is not an index into render.materials (0..${r.materials.length - 1})`);
    if (!isVec(pt.transform, 16)) err(p + '.transform', 'must be 16 numbers (column-major 4x4)');
    else if (!near(pt.transform[15], 1, 1e-6))
      warn(p + '.transform', `element 15 is ${pt.transform[15]}, expected 1 for an affine matrix`);

    if (pt.role !== undefined)
      err(p + '.role', 'was replaced by `component` in version 2. role:"wheel" becomes component:{type:"wheel",radius:...}; role:"weapon" becomes component:{type:"weapon",class:...,dir:...}.');

    // mass, per sections 3.1.1 and 3.1.2
    if (pt.fill !== undefined && (!isNum(pt.fill) || pt.fill < 0 || pt.fill > 1))
      err(p + '.fill', 'must be a number from 0 to 1');
    if (meshOK && matOK && isVec(pt.transform, 16)) {
      const V = Math.abs(mvol[pt.mesh]) * basisDet(pt.transform);
      if (V <= 1e-9) noMeshVol++;
      solid += V;
      const d = isNum(r.materials[pt.material].density) ? r.materials[pt.material].density : 1000;
      const fl = isNum(pt.fill) ? pt.fill : 1;
      if (pt.fill === undefined && d > 2000 && V > 0.25)
        warn(p + '.fill', `absent on a ${V.toFixed(2)} m3 part of density ${d}, so it is treated as a solid billet weighing ${(V * d).toFixed(0)} kg. Builder geometry is solid: see section 3.1.2.`);
      mass += V * fl * d;
    }

    // ---- component ----
    const c = pt.component;
    if (c !== undefined) {
      const cp = p + '.component';
      if (typeof c !== 'object' || c === null || Array.isArray(c)) { err(cp, 'must be an object'); return; }
      const t = c.type;
      if (typeof t !== 'string' || !t) { err(cp + '.type', 'must be a non-empty string'); return; }

      const spec = COMPONENTS[t];
      if (!spec) {
        if (/^[a-z0-9]([a-z0-9-]*[a-z0-9])?:[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(t)) {
          bump(t);
          warn(cp + '.type', `"${t}" is a vendor extension; other consumers will load this part as structure`);
        } else {
          err(cp + '.type', `"${t}" is not one of ${Object.keys(COMPONENTS).join(', ')}. A bare unknown type is an error, not an extension -- namespace it as "vendor:${t}" if it is yours.`);
        }
        return;
      }

      bump(t);
      for (const [k, [desc, ok]] of Object.entries(spec.req))
        if (!(k in c)) err(`${cp}.${k}`, `is required on a ${t} and must be ${desc}`);
        else if (!ok(c[k])) err(`${cp}.${k}`, `must be ${desc}, got ${JSON.stringify(c[k])}`);
      for (const [k, [desc, ok]] of Object.entries(spec.opt))
        if (k in c && !ok(c[k])) err(`${cp}.${k}`, `must be ${desc}, got ${JSON.stringify(c[k])}`);
      for (const k of Object.keys(c))
        if (k !== 'type' && !(k in spec.req) && !(k in spec.opt))
          warn(`${cp}.${k}`, `is not a field of a ${t}; consumers will ignore it`);

      // direction-ish vectors should be unit length where they mean a direction
      for (const k of ['dir', 'axis'])
        if (Array.isArray(c[k]) && isVec(c[k], 3)) {
          const L = Math.hypot(...c[k]);
          if (L < 1e-6) err(`${cp}.${k}`, 'is a zero vector and has no direction');
          else if (!near(L, 1, 0.02)) warn(`${cp}.${k}`, `length is ${L.toFixed(3)}, expected a unit vector`);
        }

      if (t === 'wheel' && c.driven === undefined && c.steered === undefined)
        warn(cp, 'is a wheel that is neither driven nor steered; it is a castor, which may be intended');
    }

    if ('animate' in pt)
      err(p + '.animate', 'was removed in version 3. A spin rate is a producer\'s opinion about its own machine; a part that really turns is a body with a joint (SPEC 6), and decoration is the consumer\'s to choose.');
  });
  if (E.length) return { errors: E, warnings: W, info: null };

  // ---- domain, cross-examined against the components ----
  if (doc.domain !== undefined) {
    if (!Array.isArray(doc.domain)) err('domain', 'must be an array');
    else {
      if (doc.domain.length === 0) warn('domain', 'is empty, so the file is admitted to every arena');
      for (const d of doc.domain) {
        if (d === 'ground') { err('domain', '"ground" was a version 1 alias; write "land"'); continue; }
        if (!DOMAINS.includes(d)) { warn('domain', `"${d}" is not a known domain; consumers should ignore it`); continue; }
        const need = DOMAIN_NEEDS[d];
        const missing = (need.all || []).filter(t => !tally[t]);
        if (missing.length)
          warn('domain', `declares "${d}" but has no ${missing.join(' or ')} component`);
        if (need.any && !need.any.some(t => tally[t]))
          warn('domain', `declares "${d}" but has no ${need.any.join(', ')} to support it. Declaring a domain is a claim about capability, not a request.`);
      }
    }
  } else warn('domain', 'absent, so the file is admitted to every arena');

  // ---- forward ----
  if (doc.forward !== undefined) {
    if (!isVec(doc.forward, 3)) err('forward', 'must be 3 numbers');
    else {
      const L = Math.hypot(...doc.forward);
      if (!near(L, 1, 0.02)) warn('forward', `length is ${L.toFixed(3)}, expected a unit vector`);
    }
  }

  // ---- structure: bodies and joints. SPEC 5 and 6 ----
  //
  // These are the checks a schema cannot reach, and they are the ones a producer is most
  // likely to get wrong, because every one of them is about agreement BETWEEN arrays rather
  // than the shape of any one of them.
  // =========================================================================
  const bodies = doc.bodies, joints = doc.joints;

  if (joints !== undefined && bodies === undefined)
    err('joints', 'is present without `bodies`. A joint names bodies by index, so there must be bodies to name. SPEC 2.');

  if (Array.isArray(bodies) && Array.isArray(r.parts)) {
    // ---- the partition must be exact: none missing, none twice. SPEC 5.1 ----
    const owner = new Array(r.parts.length).fill(-1);
    bodies.forEach((b, bi) => {
      if (!b || !Array.isArray(b.parts)) return;
      for (const pi of b.parts) {
        if (!Number.isInteger(pi) || pi < 0 || pi >= r.parts.length) {
          err(`bodies[${bi}]`, `names part ${pi}, which does not exist (${r.parts.length} parts)`);
        } else if (owner[pi] !== -1) {
          err(`bodies[${bi}]`, `part ${pi} is already in body ${owner[pi]}. A part in two bodies has two motions. SPEC 5.1.`);
        } else owner[pi] = bi;
      }
    });
    const orphans = owner.map((o, i) => o === -1 ? i : -1).filter(i => i >= 0);
    if (orphans.length)
      err('bodies', `${orphans.length} part(s) are in no body (${orphans.slice(0, 8).join(', ')}${orphans.length > 8 ? '…' : ''}). The partition must be complete. SPEC 5.1.`);
  }

  if (Array.isArray(joints) && Array.isArray(bodies)) {
    const nb = bodies.length, seenId = new Set();
    const movedBy = new Map();          // body index -> joint that moves it

    joints.forEach((j, ji) => {
      const at = `joints[${ji}]`;
      if (!j || typeof j !== 'object') return;

      if (seenId.has(j.id)) err(at, `id ${JSON.stringify(j.id)} is used by more than one joint; ids must be unique`);
      seenId.add(j.id);

      const ref = (v, what) => {
        if (!Number.isInteger(v) || v < 0 || v >= nb) { err(at, `${what} is body ${v}, which does not exist (${nb} bodies)`); return false; }
        return true;
      };
      const okBody = ref(j.body, '`body`'), okBase = ref(j.base, '`base`');
      if (okBody && okBase && j.body === j.base)
        err(at, 'moves a body against itself. SPEC 6: a joint relates two bodies.');

      if (okBody) {
        if (movedBy.has(j.body))
          err(at, `body ${j.body} is already moved by ${JSON.stringify(movedBy.get(j.body))}. A body driven by two joints is over-constrained.`);
        else movedBy.set(j.body, j.id);
      }

      // axis must be a direction, not a length. A non-unit axis silently scales a rotation.
      if (isVec(j.axis, 3)) {
        const L = Math.hypot(...j.axis);
        if (L < 1e-9) err(at, '`axis` is the zero vector, so it names no line');
        else if (!near(L, 1, 1e-3)) warn(at, `\`axis\` has length ${L.toFixed(4)}, not 1; consumers should normalise but a producer should not rely on it`);
      }

      if (isNum(j.min) && isNum(j.max) && j.min > j.max)
        err(at, `min ${j.min} is greater than max ${j.max}`);
      if ((j.type === 'hinge' || j.type === 'slide') && !(isNum(j.min) && isNum(j.max)))
        warn(at, `is a ${j.type} with no limits. An absent limit reads as unknown; if it turns without end it is a slew. SPEC 6.2.`);

      if (j.type === 'follower' && Array.isArray(j.ends) && j.ends.length === 2) {
        const [a, b] = j.ends;
        if (a && b && Number.isInteger(a.body) && Number.isInteger(b.body)) {
          ref(a.body, '`ends[0].body`'); ref(b.body, '`ends[1].body`');
          if (a.body === b.body)
            err(at, `has both pins on body ${a.body}, so its pose never changes and declaring it achieves nothing. SPEC 6.4.`);
        }
      }
    });

    // ---- exactly one root, and a tree rather than a graph. SPEC 5.2, 1.5 ----
    // Only `body` and `base` are structural edges; a follower's `ends` are constraints and
    // must not be walked, or every machine with a ram looks like it has a cycle. SPEC 6.4.
    if (nb > 0) {
      const roots = [];
      for (let b = 0; b < nb; b++) if (!movedBy.has(b)) roots.push(b);
      if (roots.length === 0)
        err('joints', 'every body is moved by some joint, so there is no fixed frame for the machine to hang from. The joint graph must contain a cycle. SPEC 5.2.');
      else if (roots.length > 1 && joints.length)
        // NOT an error. A build routinely carries a part that is simply not bolted into the
        // jointed chain, and a body no joint moves is by definition part of the fixed frame.
        // Requiring exactly one rejected the first machine the reference producer exported,
        // whose four roots were all correct. SPEC 5.2.
        warn('joints', `bodies ${roots.join(', ')} are moved by no joint, so they are all part of the fixed frame. If any of them was meant to move, it is not bolted into the chain.`);

      // walk from each body up its chain of bases; a repeat means a cycle
      {
        for (let b = 0; b < nb; b++) {
          const seen = new Set([b]);
          let cur = b, hops = 0;
          while (movedBy.has(cur) && hops++ <= nb) {
            const j = joints.find(x => x && x.id === movedBy.get(cur));
            if (!j || !Number.isInteger(j.base)) break;
            cur = j.base;
            if (seen.has(cur)) { err('joints', `body ${b} is in a loop of joints; the structure must be a tree. A joint whose two ends are also bolted together is braced solid and should not be written at all. SPEC 1.5.`); break; }
            seen.add(cur);
          }
        }
      }
    }
  }

  // ---- origin convention, and the declared box against the real one ----
  const real = worldBounds(r);
  if (doc.bounds && isVec(doc.bounds.min, 3) && isVec(doc.bounds.max, 3)) {
    const { min, max } = doc.bounds;
    for (let a = 0; a < 3; a++) if (min[a] > max[a]) err('bounds', `min[${a}] is greater than max[${a}]`);
    if (!near(min[1], 0, 1e-3))
      warn('bounds.min', `y is ${min[1]}, but the convention puts the lowest point at y = 0`);
    const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
    if (!near(cx, 0, 1e-2) || !near(cz, 0, 1e-2))
      warn('bounds', `footprint centre is (${cx.toFixed(3)}, ${cz.toFixed(3)}), but the convention centres it on x = z = 0`);
    if (real) {
      const off = Math.max(...[0, 1, 2].map(a => Math.max(Math.abs(real.min[a] - min[a]), Math.abs(real.max[a] - max[a]))));
      if (off > 0.05)
        warn('bounds', `disagrees with the geometry by up to ${off.toFixed(3)} m; consumers that trust it will misplace the machine`);
    }
  } else warn('bounds', 'absent or malformed; consumers may have to compute it');

  // ---- is the computed mass meaningful? section 3.1.1 ----
  let fill = null;
  if (real) {
    const bv = (real.max[0] - real.min[0]) * (real.max[1] - real.min[1]) * (real.max[2] - real.min[2]);
    if (bv > 1e-9) {
      fill = solid / bv;
      if (fill < 0.02)
        warn('render', `solid volume is ${(fill * 100).toFixed(1)}% of the bounding box, so the geometry is a shell and mass is not meaningful. A consumer will have to fall back to the box with a fill factor of its own.`);
      else if (fill > 1.0)
        warn('render', `solid volume is ${(fill * 100).toFixed(0)}% of the bounding box, which is impossible. Overlapping parts or inconsistent winding.`);
    }
  }
  if (noMeshVol) warn('render', `${noMeshVol} part(s) enclose no volume and contribute no mass`);

  // ---- does the mass imply a physically possible machine? section 3.1.2 ----
  if (real) {
    const bv = (real.max[0] - real.min[0]) * (real.max[1] - real.min[1]) * (real.max[2] - real.min[2]);
    if (bv > 1e-9 && mass > 0) {
      const eff = mass / bv;
      if (eff > 2000)
        warn('render', `mass ${mass.toFixed(0)} kg in a ${bv.toFixed(2)} m3 box is an overall density of ${eff.toFixed(0)} kg/m3. Almost nothing drivable is that dense -- a car is about 150. A fill is missing (section 3.1.2) or a density is wrong.`);
      else if (eff < 30)
        warn('render', `mass ${mass.toFixed(0)} kg in a ${bv.toFixed(2)} m3 box is an overall density of ${eff.toFixed(0)} kg/m3, lighter than balsa. A density is probably missing.`);
    }
  }

  return { errors: E, warnings: W, info: { mass, solid, fill, tally } };
}
