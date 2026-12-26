// bgcf/three -- optional Three.js adapter.
//
// The core (`bgcf`) has no 3D dependency on purpose: a studio on Unity, Godot or its own engine uses
// the parse-and-compute half. This subpath is for the ones already on Three.
//
//   import { toThree } from 'bgcf/three';
//   scene.add(await toThree(json));                 // resolves `three` itself
//   scene.add(await toThree(json, { THREE }));      // or hand it a vendored copy

import { load, Machine } from './index.js';

async function resolveTHREE(given) {
  if (given) return given;
  try { return await import('three'); }
  catch {
    throw new Error(
      "bgcf/three could not resolve 'three'. Pass it in instead -- toThree(doc, { THREE }) -- " +
      'which is also how to use a vendored build or an import map.'
    );
  }
}

/**
 * Build a THREE.Group for a machine.
 *
 * Geometries and materials are shared by index exactly as the file shares them (SPEC section 1.4), so
 * a machine with forty identical bolts creates one geometry and one material, not forty.
 *
 * @param {object|string|Machine} input
 * @param {object} [opts]
 * @param {object} [opts.THREE]            a Three.js namespace; resolved from 'three' if omitted
 * @param {boolean} [opts.strict=true]     passed to load()
 * @param {boolean} [opts.shadows=true]    set castShadow/receiveShadow on each mesh
 * @param {boolean} [opts.flatShading=false]
 * @returns {Promise<object>} a THREE.Group whose userData.machine is the Machine
 */
export async function toThree(input, opts = {}) {
  const THREE = await resolveTHREE(opts.THREE);
  const machine = input instanceof Machine ? input : load(input, { strict: opts.strict !== false });
  const doc = machine.doc;
  const r = doc.render;

  const group = new THREE.Group();
  group.name = machine.name || 'bgcf-machine';

  // ---- materials, shared by index ----
  const mats = r.materials.map((m, i) => {
    const mat = new THREE.MeshStandardMaterial({
      metalness: m.metal,
      roughness: m.rough,
      flatShading: !!opts.flatShading,
    });
    // albedo is LINEAR RGB (SPEC 3.1). Handing linear values to a colour that expects sRGB is the
    // usual way a BGCF machine ends up looking washed out.
    setLinear(THREE, mat.color, m.albedo);
    if (Array.isArray(m.emit)) {
      mat.emissive = new THREE.Color();
      setLinear(THREE, mat.emissive, m.emit);
      mat.emissiveIntensity = 1;
    }
    if (Number.isFinite(m.alpha) && m.alpha < 1) {
      mat.transparent = true;
      mat.opacity = m.alpha;
      mat.depthWrite = false;
    }
    mat.name = `bgcf-material-${i}`;
    return mat;
  });

  // ---- geometries, shared by index ----
  const geos = r.meshes.map((m, i) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.nrm), 3));
    g.setIndex(new THREE.BufferAttribute(
      (m.pos.length / 3) > 65535 ? new Uint32Array(m.idx) : new Uint16Array(m.idx), 1));
    g.computeBoundingSphere();
    g.name = `bgcf-mesh-${i}`;
    return g;
  });

  // ---- parts ----
  r.parts.forEach((pt, i) => {
    const mesh = new THREE.Mesh(geos[pt.mesh], mats[pt.material]);
    // The transform is column-major, which is what fromArray expects. Applied as a matrix rather than
    // decomposed, so non-uniform scale survives (SPEC 1.3).
    mesh.matrixAutoUpdate = false;
    mesh.matrix.fromArray(pt.transform);
    mesh.matrixWorldNeedsUpdate = true;
    mesh.name = `bgcf-part-${i}`;
    if (opts.shadows !== false) { mesh.castShadow = true; mesh.receiveShadow = true; }
    mesh.userData.bgcf = { part: i, component: pt.component || null, animate: pt.animate || null };
    group.add(mesh);
  });

  group.userData.machine = machine;
  return group;
}

function setLinear(THREE, color, rgb) {
  if (!Array.isArray(rgb)) return;
  const cs = THREE.LinearSRGBColorSpace || THREE.LinearSRGBColorSpace === '' ? THREE.LinearSRGBColorSpace : undefined;
  if (cs !== undefined && typeof color.setRGB === 'function' && color.setRGB.length >= 4) {
    color.setRGB(rgb[0], rgb[1], rgb[2], cs);
  } else {
    color.setRGB(rgb[0], rgb[1], rgb[2]);
  }
}

/** Dispose every geometry and material a toThree() group created. */
export function dispose(group) {
  const seen = new Set();
  group.traverse(o => {
    if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose(); }
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) if (!seen.has(m)) { seen.add(m); m.dispose(); }
  });
}

export default { toThree, dispose };
