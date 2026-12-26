# Battlegrounds Creation Format (BGCF)

An open format for **one finished machine**: triangle geometry, materials, a transform for every part,
a declaration of which parts do something and what they physically are, and — new in version 3 —
**which parts move relative to which, and how**. One UTF-8 JSON file, no external references.

```
.bgcf.json        model/vnd.bgcf+json
```

**[Read the spec](SPEC.md)** · [JSON Schema](schema/bgcf-v3.schema.json) · [Examples](examples/)

## Why not glTF

glTF carries geometry and materials better than this will, and if you only need a mesh you should use
it. BGCF exists for the part glTF does not carry: **a machine description.** Which parts drive, which
lift, which shoot, where they are, which of them are one rigid object, what hinges or slews against
what, and enough physical fact to simulate the thing rather than only draw it.

glTF has a skin and an animation track, which answer a different question: *what does this play back?*
BGCF's joints answer *what can this be driven to do?* — a range a solver or an operator moves through,
not a timeline. A file says a boom travels through one radian; it does not say how fast, because that
belongs to an engine and a hydraulic circuit rather than to the machine's description.

## Fifteen minutes

```bash
npm install bgcf
```

```js
import { load } from 'bgcf';              // no 3D dependency

const m = load(json);
m.mass;              // kg, computed from geometry, material density and fill
m.centreOfMass;      // [x, y, z]
m.inertia;           // 3x3 about the centre of mass
m.wheels;            // { count, driven, steered, radii, wheelbase, track }
m.weapons;           // [{ class, mount, dir, colour, name }] in world space
m.lift;              // { rotors, wings, discArea, wingArea }
m.supportsDomain('air');   // does it carry anything that could fly?

// version 3: what is rigid, and what moves
m.bodies;            // [{ index, parts, mass, centreOfMass }] -- mass computed, never stated
m.joints;            // [{ id, type, body, base, label, axis, pivot, min, max }]
m.fixedFrame;        // body indices no joint moves -- found by elimination, not declared
m.controls;          // [{ label, joints, min, max }] -- what an operator would be given

m.describe();        // "Excavator: 1642 kg, 2 wheels, 4 controls over 7 bodies"
```

Already on Three.js:

```js
import { toThree } from 'bgcf/three';

scene.add(await toThree(json));                // resolves `three` itself
scene.add(await toThree(json, { THREE }));     // or hand it a vendored build / import map
```

From the shell:

```bash
npx bgcf-validate yourfile.bgcf.json
```

**The core deliberately has no 3D dependency.** On Unity, Godot or your own engine, the parse-and-compute
half is all you need and it will not drag a renderer in behind it.

## Mass is computed, not declared

A file states what it is **made of** — geometry, material density, and how much of each part's volume is
actually material — and the consumer computes the rest.

This is deliberate, and [SPEC §3.1.2](SPEC.md) exists because the obvious implementation is wrong: a
builder's geometry is solid, so a chassis modelled as a box and multiplied by the density of steel is a
21-tonne billet. The reference buggy weighed **24 tonnes** the first time this was implemented. Three
corrections are needed and all three are easy to miss:

- take volumes as magnitudes, because real meshes are sometimes wound inside out and would otherwise
  *subtract* mass;
- scale by the determinant of the part transform's 3×3 basis;
- apply `fill`, the fraction of a part's enclosed volume that is actually material.

This library carries all of it, so that no consumer has to rediscover any of it.

## What it will not do

**No normalised, producer-relative figures.** Version 1 let a producer declare `powerRaw: 0.7` on its
own private scale, which made the interesting half of the format unreadable by anyone else. Version 2
removed every one of them: a file states what it is made of, and the consumer decides what that is
worth. SPEC §9 makes that a promise rather than an omission.

The same rule is why a joint carries a range but no speed, and why a body carries no mass field: both
would be a producer's opinion about its own machine, and the second is derivable from geometry and
density anyway.

**Versions 1 and 2 are both withdrawn**, each for something that was wrong rather than merely old.
Version 1 let a producer grade its own machine. Version 2 could not say that any part of a machine
moved. A consumer should reject `version: 1` and `version: 2` rather than attempt a partial read; this
library does. SPEC §0.4 and §9 give the reasoning, and `SPEC-v2.md` is kept for reference.

## Tests

```bash
npm test                         # analytic mass properties, structure, and the Three adapter
node bin/bgcf-validate.mjs examples/*.bgcf.json
python3 tools/test/teeth.py      # single-fault mutations, each asserted to be caught
python3 tools/test/schema_check.py
```

The mass properties are checked against closed-form answers rather than against themselves: a box has a
known inertia tensor, and `test/core.test.mjs` asserts all three axes, the parallel-axis shift, and that
two half-boxes sum to one whole box. The structure suite does the same for version 3: per-body masses
are checked against known fills **and against the machine total**, and ten structural faults — a part in
two bodies, a body driven by two joints, a joint graph with no fixed frame — are each asserted to be
caught rather than merely hoped about.

`three` is an **optional** peer dependency. Without it the adapter suite reports SKIPPED and `npm test`
still passes; set `THREE_PATH`, vendor a build at `vendor/three.module.js`, or `npm i -D three` to run
it.

## Contributing an implementation

A reader in another engine is the most useful thing anyone can add. If something in the spec is
ambiguous enough to need a question, that is a bug in the spec — please open an issue.

## Licence

See [LICENSE](LICENSE).
