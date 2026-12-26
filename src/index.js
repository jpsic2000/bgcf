// bgcf -- reference reader for the Battlegrounds Creation Format v2.
//
// No 3D dependency: parse, validate and compute. A studio on Unity, Godot or its own engine uses this
// half; the optional `bgcf/three` subpath adds a Three.js adapter on top.
//
//   import { load } from 'bgcf';
//   const m = load(json);
//   m.mass; m.centreOfMass; m.wheels; m.weapons;

import { validate } from './validate.js';
import {
  xform, xformDir, normalise, basisDet,
  partMassProps, inertiaFromCovariance, inertiaAboutCoM,
} from './geometry.js';

export { validate } from './validate.js';
export * as geometry from './geometry.js';

export const VERSION = 3;
export const MEDIA_TYPE = 'model/vnd.bgcf+json';

/** SPEC v2 section 5. What each domain needs at least one of. */
const DOMAIN_NEEDS = {
  land: { all: [],           any: ['wheel'] },
  air:  { all: [],           any: ['rotor', 'wing', 'thruster'] },
  sea:  { all: ['buoyancy'], any: ['rotor', 'thruster', 'wheel'] },
  sub:  { all: ['buoyancy'], any: ['rotor', 'thruster'] },
};

export class BgcfError extends Error {
  constructor(message, errors) {
    super(message);
    this.name = 'BgcfError';
    this.errors = errors || [];
  }
}

/**
 * Read a machine.
 *
 * @param {object|string} input  a parsed document or JSON text
 * @param {object} [opts]
 * @param {boolean} [opts.strict=true]  throw on validation errors. With false, `errors` is populated
 *                                      and computed values may be missing -- check it.
 * @returns {Machine}
 */
export function load(input, opts = {}) {
  const strict = opts.strict !== false;
  const doc = typeof input === 'string' ? JSON.parse(input) : input;
  const { errors, warnings } = validate(doc);
  if (errors.length && strict)
    throw new BgcfError(`not a valid BGCF v3 file:\n  ${errors.join('\n  ')}`, errors);
  return new Machine(doc, errors, warnings);
}

export class Machine {
  constructor(doc, errors = [], warnings = []) {
    this.doc = doc;
    this.errors = errors;
    this.warnings = warnings;

    this.name = (doc.meta && doc.meta.name) || null;
    this.author = (doc.meta && doc.meta.author) || null;
    this.forward = normalise(Array.isArray(doc.forward) ? doc.forward : [0, 0, 1]);
    this.domain = Array.isArray(doc.domain) ? doc.domain.slice() : [];

    const r = doc.render || { materials: [], meshes: [], parts: [] };
    this._r = r;

    this.#computeMass();
    this.#computeBounds();
    this.#collectComponents();
    this.#collectStructure();
  }

  // ---- mass, centre of mass, inertia. SPEC sections 3.1.1 and 3.1.2 ----
  #computeMass() {
    const r = this._r;
    let mass = 0, volume = 0;
    const m1 = [0, 0, 0];
    const cov = new Array(9).fill(0);
    this.flippedMeshes = [];

    r.parts.forEach((pt, i) => {
      const mesh = r.meshes[pt.mesh], mat = r.materials[pt.material];
      if (!mesh || !mat || !Array.isArray(pt.transform)) return;
      const density = Number.isFinite(mat.density) ? mat.density : 1000;
      const fill = Number.isFinite(pt.fill) ? pt.fill : 1;
      const p = partMassProps(mesh.pos, mesh.idx, pt.transform, density * fill);
      if (p.flipped) this.flippedMeshes.push(i);
      volume += p.volume;
      mass += p.mass;
      for (let k = 0; k < 3; k++) m1[k] += p.centroid[k] * p.mass;
      for (let k = 0; k < 9; k++) cov[k] += p.covariance[k];
    });

    this.mass = mass;
    this.volume = volume;
    this.centreOfMass = mass > 1e-9 ? m1.map(v => v / mass) : [0, 0, 0];
    this.inertia = inertiaAboutCoM(inertiaFromCovariance(cov), mass, this.centreOfMass);
  }

  #computeBounds() {
    const r = this._r;
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (const pt of r.parts) {
      const m = r.meshes[pt.mesh];
      if (!m || !Array.isArray(m.pos) || !Array.isArray(pt.transform)) continue;
      for (let i = 0; i + 2 < m.pos.length; i += 3) {
        const w = xform(pt.transform, m.pos[i], m.pos[i + 1], m.pos[i + 2]);
        for (let a = 0; a < 3; a++) { if (w[a] < min[a]) min[a] = w[a]; if (w[a] > max[a]) max[a] = w[a]; }
      }
    }
    this.bounds = Number.isFinite(min[0]) ? { min, max } : null;
    this.size = this.bounds ? [0, 1, 2].map(a => max[a] - min[a]) : [0, 0, 0];
  }

  // ---- the digest. This is what v1 tried to put in the file as `function`. ----
  #collectComponents() {
    const r = this._r;
    const up = [0, 1, 0];
    const f = this.forward;
    const right = normalise([
      f[1] * up[2] - f[2] * up[1],
      f[2] * up[0] - f[0] * up[2],
      f[0] * up[1] - f[1] * up[0],
    ]);

    const comps = [];
    r.parts.forEach((pt, i) => {
      const c = pt.component;
      if (!c || typeof c !== 'object' || typeof c.type !== 'string') return;
      const T = pt.transform;
      const position = Array.isArray(T) ? [T[12], T[13], T[14]] : [0, 0, 0];
      const entry = { ...c, part: i, position };
      if (Array.isArray(c.axis) && c.axis.length === 3)
        entry.worldAxis = normalise(xformDir(T, c.axis[0], c.axis[1], c.axis[2]));
      if (Array.isArray(c.dir) && c.dir.length === 3)
        entry.worldDir = normalise(xformDir(T, c.dir[0], c.dir[1], c.dir[2]));
      if (Array.isArray(T)) entry.scale = Math.cbrt(basisDet(T));
      comps.push(entry);
    });
    this.components = comps;

    const of = t => comps.filter(c => c.type === t);

    // wheels, measured along the machine's own forward axis rather than assumed to be Z
    const wheels = of('wheel');
    const proj = (p, v) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
    const spread = v => {
      if (wheels.length < 2) return 0;
      const vals = wheels.map(w => proj(w.position, v));
      return Math.max(...vals) - Math.min(...vals);
    };
    this.wheels = {
      count: wheels.length,
      driven: wheels.filter(w => w.driven === true).length,
      steered: wheels.filter(w => w.steered === true).length,
      tracked: wheels.filter(w => w.tread === 'track').length,
      radii: wheels.map(w => w.radius),
      wheelbase: spread(f),
      track: spread(right),
      items: wheels,
    };

    const rotors = of('rotor'), wings = of('wing'), thrusters = of('thruster');
    const discArea = rotors.reduce((s, x) => s + Math.PI * x.radius * x.radius, 0);
    const wingArea = wings.reduce((s, x) => s + x.area, 0);
    this.lift = { rotors, wings, discArea, wingArea, total: discArea + wingArea };
    this.thrust = { thrusters, nozzleArea: thrusters.reduce((s, x) => s + (x.area || 0), 0) };
    this.control = { surfaces: of('control'),
                     axes: [...new Set(of('control').map(c => c.axis))] };
    this.buoyancy = {
      items: of('buoyancy'),
      volume: of('buoyancy').reduce((s, x, _i) => s + (Number.isFinite(x.volume) ? x.volume : 0), 0),
    };
    this.armour = of('armour');

    this.weapons = of('weapon').map(w => ({
      class: w.class,
      name: w.name || null,
      mount: w.position,
      dir: w.worldDir || [0, 0, 1],
      colour: w.colour || null,
      part: w.part,
    }));

    this.tally = comps.reduce((t, c) => { t[c.type] = (t[c.type] || 0) + 1; return t; }, {});
  }

  /** Overall effective density, kg/m3 of bounding box. A real machine is roughly 30-2000. */
  get effectiveDensity() {
    if (!this.bounds) return null;
    const bv = this.size[0] * this.size[1] * this.size[2];
    return bv > 1e-9 ? this.mass / bv : null;
  }

  /** SPEC section 5: does this machine carry anything that could support the domain? */
  supportsDomain(d) {
    const need = DOMAIN_NEEDS[d];
    if (!need) return false;
    if (need.all.some(t => !this.tally[t])) return false;
    return need.any.length === 0 || need.any.some(t => this.tally[t]);
  }

  /** Does the file's own `domain` claim match what it is made of? */
  get domainClaimsSupported() {
    return this.domain.every(d => this.supportsDomain(d));
  }

  /** A one-line summary, for logs and gallery cards. */

  // ---- structure: what is rigid and what moves. SPEC sections 5 and 6 ----
  //
  // A consumer needs two things the render block cannot give it: which parts move together, and what
  // relates one group to the next. Both are read rather than inferred -- but the per-body mass is
  // computed here, because a mass stated per body would be a figure the format refuses to carry
  // (SPEC 3.1.1): geometry and density are in the file, so the number is derivable.
  #collectStructure() {
    const r = this._r;
    const bodies = Array.isArray(this.doc.bodies) ? this.doc.bodies : null;
    const joints = Array.isArray(this.doc.joints) ? this.doc.joints : null;

    this.bodies = bodies ? bodies.map((b, bi) => {
      const idx = Array.isArray(b.parts) ? b.parts.filter(i => r.parts[i]) : [];
      let mass = 0;
      const m1 = [0, 0, 0];
      for (const i of idx) {
        const pt = r.parts[i], mesh = r.meshes[pt.mesh], mat = r.materials[pt.material];
        if (!mesh || !mat || !Array.isArray(pt.transform)) continue;
        const density = Number.isFinite(mat.density) ? mat.density : 1000;
        const fill = Number.isFinite(pt.fill) ? pt.fill : 1;
        const p = partMassProps(mesh.pos, mesh.idx, pt.transform, density * fill);
        mass += p.mass;
        for (let k = 0; k < 3; k++) m1[k] += p.centroid[k] * p.mass;
      }
      return { index: bi, parts: idx, mass,
               centreOfMass: mass > 1e-9 ? m1.map(v => v / mass) : null };
    }) : [];

    this.joints = joints ? joints.map(j => ({
      id: j.id,
      type: j.type,
      body: j.body,
      base: j.base,
      label: j.label || null,
      axis: Array.isArray(j.axis) ? j.axis.slice() : null,
      pivot: Array.isArray(j.pivot) ? j.pivot.slice() : null,
      // An absent limit reads as unknown, not as zero. SPEC 6.2.
      min: Number.isFinite(j.min) ? j.min : null,
      max: Number.isFinite(j.max) ? j.max : null,
      ends: Array.isArray(j.ends) ? j.ends.slice() : null,
    })) : [];

    // Bodies no joint moves are the fixed frame (SPEC 5.2) -- found by elimination, because the
    // format deliberately does not name a root.
    const moved = new Set(this.joints.map(j => j.body));
    this.fixedFrame = this.bodies.filter(b => !moved.has(b.index)).map(b => b.index);

    // What an operator would be given a control for: distinct labels, excluding followers, which are
    // carried by whatever they are pinned to rather than driven. Joints sharing a label move as one.
    const seen = new Set();
    this.controls = [];
    for (const j of this.joints) {
      if (!j.label || j.type === 'follower' || seen.has(j.label)) continue;
      seen.add(j.label);
      const same = this.joints.filter(k => k.label === j.label);
      this.controls.push({ label: j.label, joints: same.map(k => k.id), min: j.min, max: j.max });
    }
  }

  describe() {
    const bits = Object.entries(this.tally).sort().map(([k, v]) => `${v} ${k}${v > 1 ? 's' : ''}`);
    if (this.joints.length)
      bits.push(`${this.controls.length} control${this.controls.length === 1 ? '' : 's'}` +
                ` over ${this.bodies.length} bodies`);
    return `${this.name || '(unnamed)'}: ${this.mass.toFixed(0)} kg, ` +
           (bits.length ? bits.join(', ') : 'no declared components');
  }
}

export default { load, validate, Machine, BgcfError, VERSION, MEDIA_TYPE };
