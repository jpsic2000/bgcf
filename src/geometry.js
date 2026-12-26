// Mass properties of a triangle-soup machine. SPEC v2 sections 3.1.1 and 3.1.2.
//
// Every consumer needs mass, centre of mass and an inertia tensor, and every consumer would get at
// least one of the three corrections in section 3.1.1 wrong. They live here so nobody has to.

/** Transform a point by a column-major 4x4. */
export function xform(T, x, y, z) {
  return [
    T[0] * x + T[4] * y + T[8]  * z + T[12],
    T[1] * x + T[5] * y + T[9]  * z + T[13],
    T[2] * x + T[6] * y + T[10] * z + T[14],
  ];
}

/** Transform a direction: rotation and scale, no translation. */
export function xformDir(T, x, y, z) {
  return [
    T[0] * x + T[4] * y + T[8]  * z,
    T[1] * x + T[5] * y + T[9]  * z,
    T[2] * x + T[6] * y + T[10] * z,
  ];
}

export function normalise(v) {
  const L = Math.hypot(v[0], v[1], v[2]);
  return L > 1e-12 ? [v[0] / L, v[1] / L, v[2] / L] : [0, 0, 0];
}

/** |det| of the upper-left 3x3. Volume scales by this; forgetting it is the order-of-magnitude bug. */
export function basisDet(T) {
  const a0 = T[0], a1 = T[1], a2 = T[2];
  const b0 = T[4], b1 = T[5], b2 = T[6];
  const c0 = T[8], c1 = T[9], c2 = T[10];
  return Math.abs(a0 * (b1 * c2 - b2 * c1) - a1 * (b0 * c2 - b2 * c0) + a2 * (b0 * c1 - b1 * c0));
}

/** 3x3 helpers. Row-major: element (r,s) is at r*3+s, matching inertiaFromCovariance below. */
const m3mul = (A, B) => {
  const C = new Array(9).fill(0);
  for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++)
    for (let k = 0; k < 3; k++) C[r * 3 + s] += A[r * 3 + k] * B[k * 3 + s];
  return C;
};
const m3T = A => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const m3v = (A, v) => [
  A[0] * v[0] + A[1] * v[1] + A[2] * v[2],
  A[3] * v[0] + A[4] * v[1] + A[5] * v[2],
  A[6] * v[0] + A[7] * v[1] + A[8] * v[2],
];
const outer = (a, b) => [
  a[0] * b[0], a[0] * b[1], a[0] * b[2],
  a[1] * b[0], a[1] * b[1], a[1] * b[2],
  a[2] * b[0], a[2] * b[1], a[2] * b[2],
];

/** The upper-left 3x3 of a column-major 4x4, as a row-major mat3. */
export function basisMat3(T) {
  return [T[0], T[4], T[8], T[1], T[5], T[9], T[2], T[6], T[10]];
}

/**
 * Mass properties of one mesh under one transform, at a given density.
 *
 * INTEGRATION HAPPENS IN THE MESH'S OWN SPACE, and the result is transformed afterwards. That is not
 * a stylistic choice and it is the whole reason this function is shaped the way it is.
 *
 * The divergence-theorem volume of a CLOSED surface does not depend on where the surface sits. The
 * volume of an OPEN one does: the integral includes a spurious cone back to the origin, and that cone
 * grows as the mesh moves away. Real files are full of open meshes -- the shipped Robot Studio craft
 * are made of them. Transforming the vertices first and integrating afterwards therefore gives the
 * same part two different masses at two different positions, which is how this was found: two parts of
 * core-g-swm with identical 3x3 bases, differing only by 1.3 m of translation, came out at 0.102 and
 * 0.061 cubic metres.
 *
 * Integrating locally and transforming the result makes mass, centroid and inertia independent of
 * position, so identical parts weigh the same wherever they are bolted on.
 *
 * Returns volume as a MAGNITUDE: winding is inconsistent in real files and a signed sum would let an
 * inside-out mesh subtract mass.
 */
export function partMassProps(pos, idx, T, density) {
  // ---- integrate in LOCAL space ----
  let volL = 0;
  const fL = [0, 0, 0];               // first moment, local
  const CL = new Array(9).fill(0);    // covariance, local

  for (let i = 0; i + 2 < idx.length; i += 3) {
    const ia = idx[i] * 3, ib = idx[i + 1] * 3, ic = idx[i + 2] * 3;
    const a = [pos[ia], pos[ia + 1], pos[ia + 2]];
    const b = [pos[ib], pos[ib + 1], pos[ib + 2]];
    const c = [pos[ic], pos[ic + 1], pos[ic + 2]];

    const det =
      a[0] * (b[1] * c[2] - b[2] * c[1]) -
      a[1] * (b[0] * c[2] - b[2] * c[0]) +
      a[2] * (b[0] * c[1] - b[1] * c[0]);

    const v = det / 6;
    volL += v;
    for (let k = 0; k < 3; k++) fL[k] += v * (a[k] + b[k] + c[k]) / 4;

    for (let r = 0; r < 3; r++) for (let s = 0; s < 3; s++) {
      CL[r * 3 + s] += (det / 120) * (
        2 * a[r] * a[s] + 2 * b[r] * b[s] + 2 * c[r] * c[s] +
        a[r] * b[s] + b[r] * a[s] +
        a[r] * c[s] + c[r] * a[s] +
        b[r] * c[s] + c[r] * b[s]
      );
    }
  }

  // An inside-out mesh is negative throughout; flip the whole set rather than dropping it.
  const flipped = volL < 0;
  if (flipped) {
    volL = -volL;
    for (let k = 0; k < 3; k++) fL[k] = -fL[k];
    for (let k = 0; k < 9; k++) CL[k] = -CL[k];
  }

  // ---- transform the RESULT, not the vertices ----
  // x' = Bx + t, dV' = |det B| dV. Mass-weighted quantities then carry through as:
  //   m' = k·m,  f' = k·(B·f + m·t),  C' = k·(B·C·Bt + t⊗Bf + Bf⊗t + m·t⊗t)
  const k = basisDet(T);
  const B = basisMat3(T);
  const t = [T[12], T[13], T[14]];

  const mL = volL * density;
  const fLm = fL.map(v => v * density);        // mass-weighted first moment, local
  const CLm = CL.map(v => v * density);

  const volume = volL * k;
  const mass = mL * k;

  const Bf = m3v(B, fLm);
  const fW = [k * (Bf[0] + mL * t[0]), k * (Bf[1] + mL * t[1]), k * (Bf[2] + mL * t[2])];

  const BCBt = m3mul(m3mul(B, CLm), m3T(B));
  const tBf = outer(t, Bf);
  const Bft = outer(Bf, t);
  const ttm = outer(t, t).map(v => v * mL);
  const covariance = BCBt.map((v, i) => k * (v + tBf[i] + Bft[i] + ttm[i]));

  const centroid = mass > 1e-12 ? fW.map(v => v / mass) : [t[0], t[1], t[2]];

  return { volume, mass, centroid, covariance, flipped, localVolume: volL };
}

/** Inertia tensor about the origin from a mass covariance matrix: trace(C)*I - C. */
export function inertiaFromCovariance(C) {
  const tr = C[0] + C[4] + C[8];
  return [
    tr - C[0],    -C[1],     -C[2],
      -C[3],  tr - C[4],     -C[5],
      -C[6],     -C[7],  tr - C[8],
  ];
}

/** Shift an inertia tensor from the origin to the centre of mass (parallel axis, inward). */
export function inertiaAboutCoM(I, mass, d) {
  const d2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const out = I.slice();
  for (let r = 0; r < 3; r++)
    for (let s = 0; s < 3; s++)
      out[r * 3 + s] -= mass * ((r === s ? d2 : 0) - d[r] * d[s]);
  return out;
}
