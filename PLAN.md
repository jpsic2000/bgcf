# BGCF v2 — the plan from here to adoption

**Date:** 2026-12-21
**Decision taken:** backwards compatibility is not a constraint. The goal is the best open format, not
a compatible one. Version 1 is withdrawn, not deprecated.
**Gate:** nothing below starts until SPEC v2 is read and accepted. Everything is built against it.

---

## The shape of the change, in one paragraph

Version 1 let the producer state conclusions — `powerRaw`, `turnRaw`, `massRaw` — on its own private
scale, which made the interesting half of the format unreadable by anyone else. Version 2 deletes the
`function` block entirely. Parts instead declare **what they are** from a closed, format-owned
vocabulary of eight component types carrying only measurements a producer genuinely has, and materials
declare **density** so mass is computed from geometry already in the file. The consumer decides what a
driven wheel is worth. This also closes a pay-to-win hole: a hand-edited v1 file could claim
`powerRaw: 1.0`; a v2 file can only claim "this wheel is driven", and the engine prices it.

---

## Phase 1 — Schema and validator

**Depends on:** spec accepted. **Size:** an afternoon. **Blocks:** everything.

| Item | Detail |
|---|---|
| `schema/bgcf-v2.schema.json` | Mechanical from §2–§4. Component types as a discriminated union on `type`; `pattern` allowing `vendor:name` extensions. Drop `function` entirely. |
| `tools/validate.mjs` → v2 | Keep the existing shape (no dependencies, errors vs warnings). Existing coherence checks stay: index bounds, `nrm`/`pos` agreement, triangle indices in range. |
| **New checks** | Component fields against their declared type. Bare unknown `type` = error; `vendor:` prefixed = pass. Domain vs components (§5 table) = warning. Winding consistency per mesh = warning. Computed volume ÷ bounding-box volume outside ~0.1–1.0 = warning. |
| **Check to NOT write** | Index-edge-pair closure. It fails on 100% of real files because hard-edged normals duplicate seam vertices. Measured, not assumed. |

---

## Phase 2 — The reference loader

**Depends on:** Phase 1. **Size:** a day or two. **This is the highest-leverage item in the whole plan.**

Adoption happens when supporting a format is cheaper than not supporting it. Target: a stranger goes
from nothing to a rendered, physically-described machine in **fifteen minutes**.

### One package, subpath exports

`bgcf` — not a family of packages. Fewer things to keep in version step.

```
bgcf            → parse, validate, compute. No 3D dependency at all.
bgcf/three      → adapter returning a THREE.Object3D
```

The core being engine-agnostic matters: a studio on Unity, Godot or its own engine must be able to use
the parse-and-compute half without pulling in Three.js. That is the difference between a loader and a
Three.js plugin.

### What the core returns

| Returns | Why it is in the library and not the format |
|---|---|
| Parsed document, validated | — |
| **Mass, centre of mass, inertia tensor** | Computed per §3.1.1, including the absolute-value and transform-determinant corrections. Every consumer needs this and every consumer would get it subtly wrong. |
| **Component digest** — wheels (count, radii, wheelbase, track), lift sources, thrust axes, weapon mounts in world space | This is the convenience that v1 tried to put in the file as `function`. It belongs here: computed, consistent, and not the producer's opinion. |
| Domain support check | The §5 table, as data. |

**The convenience layer moved from the format to the library.** That is the central architectural move
of v2 and the reason removing `function` costs consumers nothing.

### The forcing function

**Contraption Battlegrounds consumes the format through this package**, not through a bespoke reader.
It is the most demanding consumer available, so the loader cannot ship broken without breaking the
game. It also satisfies the standing rule that modules live in separate files rather than in the
engine — the loader sits beside `vendor/three.module.js` and is imported, not inlined.

---

## Phase 3 — Migrating the three apps

**Depends on:** Phase 2. Lopsided on purpose: the writers get simpler, the reader does the work.

### 3a. Invention Lab (writer) — *easier than it is today*

It already knows it placed a motor, four wheels and a gun. Today it must estimate `powerRaw` and
`massRaw` from that; tomorrow it reports the parts and stops guessing. Add `density` per material from
its existing material choices. **Net: less code.**

### 3b. Robot Studio (writer) — same change

Mechanical. No new intelligence required.

### 3c. Contraption Battlegrounds (reader) — *the real work*

1. Import the `bgcf` package; delete the bespoke v1 reader.
2. **New interpretation layer:** declared components + computed mass → arena stats. Roughly one
   function, in the same territory as `applyWeight`.
3. **Balance pass.** Craft that previously arrived with `powerRaw: 0.7` now arrive with four driven
   wheels of radius 0.42 and a mass of 880 kg. The mapping has to be tuned against the existing free
   arenas and the four Frontier chapters so nothing that was balanced stops being balanced.
4. Reject `version: 1` with a clear message rather than attempting a partial read.

Balance is the risk in this phase, not parsing. Budget for playtesting, not for code.

### 3d. Re-export the examples — *and note why this cannot be automated*

The four v1 examples must become v2. Geometry, materials and transforms are unchanged, so most of it
is a script.

**But `red-raider.bgcf.json` declares four wheels and tags no part as a wheel.** There is no way to
know which of its thirteen parts they are without opening it. The migration of the example files is
blocked by the exact defect v2 exists to fix, which is the most concise argument for the change that
could be made. Converting them means re-exporting from the apps once 3a is done, or tagging by hand.

---

## Phase 4 — Distribution

**Depends on:** Phase 2 for anything published; the rest can run in parallel.

Ranked by what actually moves adoption, not by effort.

| # | Item | Size | Notes |
|---|---|---|---|
| 1 | **Publish `bgcf` to npm** | small | Claim the name early. Core + `/three` subpath. |
| 2 | **Browser validator** — drop a file, get a verdict | half a day | Static page on sicolistudios.com, the same validator compiled for the browser. Removes the writer-side friction that is where implementers give up. No install, no sign-in. |
| 3 | **A corpus** — downloadable `.bgcf.json` craft | ongoing | A format with no files has nothing to read. The gallery is more persuasive than the spec. Feed it from the nine custom craft and Invention Lab exports. |
| 4 | **SchemaStore registration** | an hour | PR to `schemastore/json` with `fileMatch: ["*.bgcf.json"]`. Anyone editing a file in VS Code gets validation and autocomplete for free. Cheap, real, and it makes the format discoverable by accident. |
| 5 | **Declare the media type now, register later** | spec: done | `model/vnd.bgcf+json` is already in SPEC §0. The `model/` tree is right for 3D (glTF uses `model/gltf+json`) and `vnd.` needs only a form to IANA, no standards action. Serve it with that type from sicolistudios.com immediately; filing can trail. |
| 6 | **README rewrite + GitHub topics** | an hour | Trivially neglected and it is the first thing anyone sees. One paragraph on what it is and why it is not glTF, the fifteen-minute quickstart, a link to the live validator. |

### What "not glTF" has to say

The honest competitive position, worth writing into the README: glTF already carries geometry and
materials better than BGCF will. BGCF's reason to exist is the part glTF does not carry — **a machine
description**: which parts drive, which lift, which shoot, where they are, and enough physical fact to
simulate it. If BGCF reads as "glTF with extra fields" it loses. If it reads as "a machine description
that happens to carry geometry" it has a niche nobody is serving.

---

## Phase 5 — Hand off to Invention Lab

**Depends on:** Phase 4 items 1–2.

Once the format is published, versioned and easy to implement, the coachwork work resumes in the other
chat against `claude/invention-lab/HANDOFF-vehicle-studios-and-the-coachwork-engine-2026-12-21.md`.

One consequence worth carrying across: the coachwork engine ships **parameters, not geometry** — a
control cage of ~30 points — and bakes to triangles only on export. Under v2 that baked body is
structure, and its mass now comes from the material density the user chose for the panel. Panel
material becomes a real decision with a physical consequence, which is a better design than it was
before this change.

---

## Critical path

```
SPEC v2 accepted
  └─ Phase 1  schema + validator
       └─ Phase 2  bgcf package  ◄── highest leverage
            ├─ Phase 3a/3b  writers (easy)
            │     └─ Phase 3d  re-export examples
            ├─ Phase 3c  Battlegrounds reader + BALANCE PASS  ◄── largest risk
            └─ Phase 4  npm, validator page, SchemaStore, MIME, README
                 └─ Phase 5  Invention Lab coachwork (other chat)
```

Two things are genuinely hard: **the Battlegrounds balance pass** and **getting a corpus worth
reading**. Everything else is a known quantity.

---

## The thing none of this achieves

None of the six distribution items makes BGCF a standard. **One other studio shipping a reader does.**
Everything above exists to make that cheap enough to happen without anyone having to be persuaded. The
measure of success is not that the spec is good — it is that someone who has never spoken to Sicoli
Studios ships a file loader and does not need to ask a question to do it.

---

## Not in scope, deliberately

- **Joints and hinges.** A real gap, but every field added makes a reader more expensive, and cheapness
  matters more than completeness right now. §7 permits adding them in a minor revision.
- **Control bindings / input mapping.** Same reasoning. The consumer owns control.
- **Animation beyond decorative spin.** Consumers animate from their own simulation.
- **Any normalised figure, ever.** SPEC §7 makes this a promise rather than an omission.
