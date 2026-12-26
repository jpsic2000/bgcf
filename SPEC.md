# Battlegrounds Creation Format — version 3

A BGCF file is a single UTF-8 JSON object describing one finished machine: its triangle geometry, its
materials, a transform for every part, a declaration of which parts do something and what they
physically are, and — new in version 3 — **which parts move relative to which, and how**. It
references no external files.

Extension: `.bgcf.json`
Media type: `model/vnd.bgcf+json`

A readable version of this document is published at <https://sicolistudios.com/format/>.

---

## 0. What changed in version 3, and why

Versions 1 and 2 described machines that **stand still**. Every part had a transform and that
transform was final: a file said where the boom was, never that it was a boom.

That was not a gap anybody noticed, because the first consumer was an arena where creations drive and
shoot. It becomes the whole problem the moment a consumer wants a machine that *works* — an excavator
that digs, a crane that slews, a loader that lifts. Those machines are not described by version 2 in
any form. They export as sculpture.

Version 3 adds two things, and deletes one.

### 0.1 `bodies` — which parts move together

A producer explodes its parts into sub-meshes on the way out: one engine becomes a block, two heads
and a manifold. Version 2 had no way to say those four are one object, and it did not need one,
because nothing moved.

Nothing downstream can recover it either. A consumer looking at forty transforms has no way to know
which fourteen of them are the boom, and it cannot hinge a boom it cannot identify.

`bodies` is that partition, and only the producer can state it. See §5.

### 0.2 `joints` — how bodies move relative to each other

A joint names two bodies, an axis, a pivot and a range. Four kinds cover every machine either
producer builds: a hinge that stops, a slide that stops, a slew that goes right round, and a follower
whose pose is forced by the two bodies it is pinned between. See §6.

Everything a consumer needs to compute reach, swing arc, bucket capacity, tipping moment or cycle
geometry then follows from the file. **None of those numbers is in it**, and none will be — §4.2
applies to joints exactly as it applies to components. A producer states structure; a consumer does
the arithmetic.

### 0.3 `animate` is deleted

Version 2 carried `animate: { type: "spin", axis, rate }` on a part, described in its own text as
decoration. With joints in the format it is a second, weaker way of saying a thing turns — a spin
that no body owns, no consumer can stop, and nothing can be mounted on.

Anything that genuinely rotates is a `slew` joint between two bodies. A vent fan that spins for the
look of it is a slew joint with no limits, and a consumer may drive it or ignore it. One way to say
one thing.

Note what is **not** deleted: `component: { type: "rotor" }` never carried a rate. Version 2 already
had this right — *"a consumer already knows that a driven wheel and a rotor turn, and animates them
from its own simulation."* Version 3 extends that correct instinct to everything else.

### 0.4 Breaking now is the cheapest it will ever be

Version 2 opened §9 with a stability promise, and this breaks it within weeks. That is worth being
plain about.

The promise is worth keeping when somebody is relying on it. At the time of writing **no consumer
outside the studio that wrote the format has shipped a reader**. The alternative to breaking now is
carrying `animate` and a bodies-shaped hole in the format for as long as anyone uses it. A format
that an implementer has to be warned about is not a format that gets adopted, and adoption is the
only thing this document is for.

Version 2 files do not load as version 3. A producer re-exports; there is no migration to write.

### 0.5 What versions 1 and 2 settled, and version 3 keeps

Version 1 let a producer **state what its machine could do** — `drive.powerRaw`, `durability.massRaw`
— normalised figures the spec itself described as *"a figure a producer believes about its own
machine"*. A stranger reading `powerRaw: 0.7` had no way to know what 0.7 meant.

Version 2 deleted every one of them and replaced them with components carrying only measurements a
producer genuinely has, plus material density so mass follows from the geometry. **The consumer
decides what a thing is worth. The file does not get a vote.**

That rule is version 3's rule too, and §9 restates it. Versions 1 and 2 are withdrawn.

---

## 1. Conventions

These five rules are what make files from different producers interchangeable. They are unchanged
from version 1.

### 1.1 Right-handed, Y up

Y is up. Units are metres throughout. A consumer can place a creation in its world with no conversion
step.

### 1.2 The origin sits under the machine

Before writing, a producer shifts everything so the **lowest point is at `y = 0`** and the
**footprint is centred on `x = z = 0`**. A creation therefore drops straight onto a surface with no
measuring.

### 1.3 Transforms stay on the part

A part's placement lives in its `transform` matrix and is **never baked into the vertex positions**.

This is the rule that matters most. Bake the transform in and the part can only ever rotate about the
machine's origin — the difference between a wheel that spins on its own axle and one that orbits the
chassis, and between a propeller that turns and one that wobbles.

Since version 2 it carries a second job. A component's position *is* its part's transform: four wheels
declared at the corners describe a wheelbase and a track width, and four declared in a line describe
something that will not corner. A baked transform destroys that.

### 1.4 Indices, not copies

Meshes and materials are shared by index. A machine with forty identical bolts stores one bolt mesh
and forty parts that point at it. Producers should deduplicate; consumers should assume the same mesh
will be referenced many times.

### 1.5 A body is a rigid group

A **body** is a maximal set of parts with no joint between them — everything that is bolted solid and
therefore moves as one. The partition is complete: every part belongs to exactly one body, and a
machine with no joints at all is one body containing every part.

This is what makes §6 small. Because a body is already maximal, a joint always connects exactly two
of them, and which bodies a joint carries is a graph walk a consumer can do for itself rather than a
list the file has to ship.

It also disposes of a case that would otherwise need a field. A joint whose two ends are *also* bolted
together by some second path cannot move — it is braced solid. Its two ends therefore fall in the
same body, and it is not a joint at all. A producer simply does not write it.

### 1.6 Numbers are rounded

Producers round to a few decimal places before writing. Files are meant to be diffable and small, not
bit-exact.

---

## 2. Root

| Field | Type | Required | Notes |
|---|---|---|---|
| `format` | string | yes | Always `"battlegrounds-creation"`. A consumer should reject anything else. |
| `version` | integer | yes | `3`. A consumer should reject `1` and `2`; see §0.4. |
| `source` | object | no | `app`, `appVersion`, `exportedAt` (epoch ms). **Diagnostic only** — never read it to decide behaviour. |
| `meta` | object | no | `name`, `author`. `author` is `null` unless the producer has a signed-in user. |
| `domain` | string[] | no | Where the machine can operate. See §7. Absent or empty means unrestricted. |
| `forward` | number[3] | no | Facing in machine space. Defaults to `[0,0,1]`. |
| `bounds` | object | no | `min` and `max` corners of the axis-aligned box, after §1.2 is applied. |
| `render` | object | **yes** | See §3. |
| `bodies` | object[] | no | Which parts move together. See §5. Absent means the whole machine is one rigid body. |
| `joints` | object[] | no | How those bodies move relative to each other. See §6. Absent means nothing articulates. |

There is no `function` block. See §0. A file may carry `bodies` without `joints` — a machine that is
rigid but whose parts a consumer may still want grouped. `joints` without `bodies` is an error:
a joint names bodies, so there must be bodies to name.

---

## 3. `render`

All three arrays are required and all three must be non-empty.

### 3.1 `materials[]`

| Field | Type | Required | Notes |
|---|---|---|---|
| `albedo` | number[3] | yes | Linear RGB, each component 0–1. |
| `metal` | number | yes | Metalness, 0–1. |
| `rough` | number | yes | Roughness, 0–1. |
| `emit` | number[3] | no | Linear RGB emission. |
| `alpha` | number | no | Below 1 the material is transparent — glass, canopies. |
| `density` | number | no | **kg/m³.** See §3.1.1. Defaults to `1000`. |

#### 3.1.1 `density` is how mass enters the format

A producer knows which material it chose — steel rather than aluminium, foam rather than lead. That is
a real fact, not an estimate, and stating it lets any consumer compute the machine's mass from
geometry the file already contains.

A consumer computes each part's volume by the divergence theorem over its mesh's triangles, scales it
by the part transform, multiplies by the part's `fill` (§3.1.2) and by the density of the material the
part references, and sums. Mass, centre of mass and the inertia tensor all fall out of this with no
further declarations.

Three details decide whether that actually works, and all three were found by running it against real
files rather than by reasoning about it:

- **Take the absolute value per mesh.** Winding is inconsistent in practice — two of the four version 1
  example craft contain meshes wound inside out, which would otherwise *subtract* mass. Sum the
  magnitudes; do not trust the sign.
- **Scale by the transform.** A part's `transform` may scale its mesh, so a mesh volume must be
  multiplied by the absolute determinant of the transform's upper-left 3×3 basis before it is summed.
  Omitting this is the most likely way to get a mass that is wrong by an order of magnitude.
- **Do not test closure by pairing index edges.** Every mesh in every version 1 example fails that
  test, because hard-edged normals duplicate vertices at every seam: the surface is watertight in space
  while its indices are not. A closure test must weld coincident positions first, or it will reject
  every real file.
- **Integrate in the mesh's own space and transform the result.** Do not transform the vertices and
  then integrate. For a closed surface the two are identical; for an **open** one they are not, because
  the integral includes a spurious cone back to the origin which grows as the mesh moves away from it.
  Open meshes are not an edge case — whole producers emit them. Transform-then-integrate therefore
  gives the same part a different mass at a different position: two parts of a shipped craft with
  identical 3×3 bases, differing only by 1.3 m of translation, came out at 0.102 and 0.061 m³.

Concretely, for `x' = Bx + t` with `k = |det B|`, integrate volume, the first moment `f` and the
covariance `C` locally, then carry them across:

```
m' = k·m
f' = k·(B·f + m·t)
C' = k·(B·C·Bᵀ + t⊗Bf + Bf⊗t + m·t⊗t)
```

Mass, centre of mass and inertia are then independent of where the part sits, which is the property
that matters: two identical parts must weigh the same wherever they are bolted on.

The useful check is on the result, not the topology. Computed volume divided by bounding-box volume
lands somewhere near 0.15–0.35 for a real machine — the four version 1 examples sit at 0.16, 0.23, 0.27
and 0.33. A ratio near zero means the geometry is a shell and mass is meaningless; a ratio above 1
means something is badly wrong. A consumer that finds either should fall back to the bounding box with
a fill factor of its own choosing, and a validator should warn.

Typical values: foam 50, wood 700, aluminium 2700, steel 7850, lead 11340. A producer with no material
model should omit the field and accept 1000.

#### 3.1.2 `fill`, and the trap that makes it necessary

`density` is the density of the **material**, not of the part. A builder's geometry is solid: a chassis
is modelled as a box, not as a hollow shell with the real thickness of its panels. Multiply that box by
the density of steel and you get a solid steel billet.

This is not a hypothetical. The version 2 reference `red-raider` has a 1.8 × 0.5 × 3.0 m chassis. Taken
as solid steel it weighs **21 tonnes**, and the whole machine came out at 24 tonnes the first time this
section was implemented. A producer that reads §3.1.1 and nothing else will make exactly that mistake.

So a part declares `fill`: the fraction of its enclosed volume that is actually material.

```
mass = |volume| × |det(basis)| × fill × density
```

`fill` is dimensionless and objective — volume of material divided by volume enclosed — so two
producers mean the same thing by `0.05`, which is the test that `powerRaw` failed. It is a fact about
**construction**, which a producer knows better than anyone: it knows whether it placed a solid block
or a panel.

| Built as | `fill` |
|---|---|
| Solid billet, ballast, armour plate | `1` |
| Cast or forged component | `0.6 – 0.9` |
| Wheel or tyre | `0.3 – 0.5` |
| Welded or cast housing | `0.1 – 0.2` |
| Tube-frame chassis, body panel, wing skin | `0.02 – 0.08` |

Keep `density` honest and put the hollowness in `fill`. Folding both into one "effective density" would
work arithmetically and destroy two useful things: a density that can be checked against physical
reality, and a material identity a consumer can use for impact sound, sparks and damage behaviour.

A validator should check the result rather than the inputs. Total mass divided by bounding-box volume
gives an overall effective density, and a real machine lands somewhere around 30–2000 kg/m³ — a car is
roughly 150. Outside that range, either a `fill` is missing or a density is wrong.

### 3.2 `meshes[]`

| Field | Type | Required | Notes |
|---|---|---|---|
| `pos` | number[] | yes | Vertex positions, flat, three numbers per vertex. |
| `nrm` | number[] | yes | Vertex normals. Same length and order as `pos`. |
| `idx` | integer[] | yes | Triangle indices, three per face. Every value must be `< pos.length / 3`. |

### 3.3 `parts[]`

| Field | Type | Required | Notes |
|---|---|---|---|
| `mesh` | integer | yes | Index into `meshes`. |
| `material` | integer | yes | Index into `materials`. |
| `transform` | number[16] | yes | Column-major 4×4. Translation at indices 12, 13, 14. See §1.3. |
| `component` | object | no | What this part **does**. See §4. Absent means structure. |
| `fill` | number | no | Fraction of the part's enclosed volume that is actually material, 0–1. Defaults to `1`. See §3.1.2. |

The version 1 `role` field is replaced by `component`. The version 2 `animate` field is deleted;
see §0.3. A part that rotates is a body on a `slew` joint.

---

## 4. `component`

A component says what a part physically is, using measurements a producer genuinely has. It never
says how good the part is. There are no normalised figures anywhere in this section, and there will
not be any in a later version.

```json
{ "type": "wheel", "radius": 0.42, "driven": true, "steered": true }
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `type` | string | yes | One of §4.1, or a namespaced extension; see §4.3. |
| … | | | Further fields per type, below. |

### 4.1 The vocabulary

Eight types. The set is closed and is the same for every producer.

| `type` | Fields | Means |
|---|---|---|
| `wheel` | `radius` (m, required), `driven` (bool), `steered` (bool), `tread` (`"tyre"` \| `"track"`) | Ground contact. `radius` with the part's transform gives ride height, wheelbase and track width. |
| `rotor` | `radius` (m, required), `axis` (number[3], required) | A powered spinning aerofoil, in the part's own space. `axis` pointing up is lift — a helicopter rotor. `axis` pointing forward is thrust — a propeller. One type covers both because the physics is the same and only the mounting differs. |
| `wing` | `area` (m², required), `axis` (number[3]) | Lift from forward motion. `axis` is the lift direction, defaulting to the part's local +Y. |
| `control` | `axis` (`"pitch"` \| `"roll"` \| `"yaw"`, required), `area` (m²) | A control surface. Several parts may share an axis. |
| `thruster` | `axis` (number[3], required), `area` (m²) | Reaction thrust along `axis` in the part's own space. `area` is nozzle exit area. |
| `weapon` | `class` (string, required), `dir` (number[3], required), `colour` (number[3]), `name` (string) | Mount position comes from the part's transform; `dir` is the firing direction in the part's own space. |
| `buoyancy` | `volume` (m³) | A sealed volume that displaces water. Omit `volume` to use the mesh's own computed volume. |
| `armour` | — | A part whose job is to absorb damage. Carries no fields: its protective value comes from its material density and its volume, both already in the file. |

A part with no `component` is structure. Structure still contributes mass, volume and collision — most
parts on most machines are structure, and that is the correct default.

### 4.2 What is deliberately absent

- **No power, torque or thrust figures.** A consumer knows rotor radius, wing area, nozzle area,
  wheel count and exact mass. What a driven wheel is *worth* is the consumer's decision, and keeping
  it there is what stops a hand-edited file from claiming to be fast.
- **No chassis block.** Footprint and height were duplicates of `bounds`, which is already in §2.
- **No drive summary.** `drive: { type, units }` is reconstructed by counting components, and the
  reconstruction is better than the declaration because it knows where each one is.
- **No mass.** See §3.1.1. `density` and `fill` are inputs to a computation, not a claim about the
  result: a producer cannot state a mass it would like to have.
- **No health or durability.** Density times volume is a better proxy than any number a producer
  would have invented, and a consumer that wants a different model has the geometry to build one.

### 4.3 Extensions

An unrecognised `type` containing a `:` is a vendor extension — `acme:grappler`. A consumer treats an
unrecognised extension as structure and loads the file. A producer must not place a function it needs
in an extension and expect it to work elsewhere.

A `type` with no `:` that is not in §4.1 is an error, not an extension. This keeps the core vocabulary
from being quietly forked.

---

## 5. `bodies`

A body is a rigid group of parts (§1.5). `bodies` is the partition of the machine into them.

```json
"bodies": [
  { "parts": [0,1,2,3,4] },
  { "parts": [5,6], "name": "boom" }
]
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `parts` | integer[] | yes | Indices into `render.parts`. Non-empty. |
| `name` | string | no | **Diagnostic only.** Never read it to decide behaviour — a consumer that keys off `"boom"` has made the producer's part library load-bearing, which §8.3 forbids. |

### 5.1 The partition must be complete

Every index into `render.parts` appears in exactly one body: none missing, none twice. A part in no
body has no defined motion, and a part in two has two.

When `bodies` is absent the file has one implicit body containing every part. That is the correct
reading of every rigid machine, and it is what makes a creation with no moving parts need no `bodies`
array at all.

### 5.2 The fixed frame is what no joint moves, and it is not declared

A body named by no joint's `body` field is part of the machine's **fixed frame** — an excavator's
tracks, a crane's chassis. There is always at least one, and usually exactly one.

It is deliberately **not** flagged. A consumer finds it by elimination, and a file that declared it
could disagree with its own joint list. Where a fact is already implied by the structure, the format
does not also assert it.

**There may be more than one, and that is not an error.** A real build often carries something that
is simply not bolted into the jointed chain: a part a child placed and never connected, a spare
mounted on a deck. Those bodies move relative to nothing, which is exactly what the fixed frame
means, so a consumer treats them as part of it and places them where their transforms say.

An earlier draft of this section required exactly one. The first machine the reference producer
exported had four, and all four were correct — a chassis and three parts that were simply sitting
there. The rule was wrong, not the machine. A consumer **may** warn that a file looks detached; it
must not refuse it.

What *is* an error is **no** fixed frame at all. If every body is moved by some joint there is
nothing for the machine to hang from, and the joint graph must contain a cycle.

### 5.3 A body has no mass field, and no transform

**No mass.** §4.2 applies here without exception. A body's mass is the sum over its parts of mesh
volume × material density × `fill`, every term of which is already in the file. A declared body mass
would be a number a producer could choose, which is the thing this format does not allow.

**No transform.** A body is a set of parts and the parts carry the transforms. Giving a body one as
well would create two places to say where something is, and they would drift.

---

## 6. `joints`

A joint says that one body moves relative to another, about or along a given line, between given
limits.

```json
"joints": [
  { "id": "slew", "label": "Slew", "type": "slew",
    "body": 1, "base": 0, "axis": [0,1,0], "pivot": [0,0.43,0] },

  { "id": "boom", "label": "Boom", "type": "hinge",
    "body": 2, "base": 1, "axis": [0,0,1], "pivot": [0.31,0.66,0],
    "min": -0.55, "max": 0.95 }
]
```

| Field | Type | Required | Notes |
|---|---|---|---|
| `id` | string | yes | Unique within the file. A consumer may use it to address the joint; a producer should keep it stable across re-exports of the same machine. |
| `type` | string | yes | `hinge`, `slide`, `slew` or `follower`. The set is closed; there are no namespaced joint extensions. |
| `body` | integer | yes | Index into `bodies` — the body this joint moves. |
| `base` | integer | yes | Index into `bodies` — what it moves against. |
| `label` | string | no | A human name for an operator. Joints **sharing a label are operated together** — the two rams of a matched pair. Absent means the joint is operated alone. |
| `axis` | number[3] | yes | Unit length, in machine space. See §6.1. |
| `pivot` | number[3] | hinge, slew | A point on the axis, in machine space. Not used by `slide`, which has no centre. |
| `min`, `max` | number | hinge, slide | Radians for `hinge`, metres for `slide`. See §6.2. |
| `ends` | object[2] | follower | See §6.4. |

### 6.1 Axis and pivot are machine space, at the rest pose

They are in the same space as every part transform, `bounds` and `forward` — the machine as the file
describes it, before anything has moved.

This is not a contradiction of §1.3. That rule forbids baking a transform into **vertices**, which
destroys information. An axis in machine space destroys nothing: it is a line, stated once, in the
one space every other coordinate in the file already uses.

A consumer poses from the rest pose outwards, carrying each joint's axis and pivot through the
motion of whatever is already beneath it. A joint on a body that is itself on a moving body must be
posed **after** the one beneath it, or it will turn about the place its pivot used to occupy. The
order is a walk out from the fixed frame (§5.2) and needs no field.

Positive rotation is **right-handed about `axis`**: with `axis` pointing at you, positive is
anticlockwise.

### 6.2 Limits, and why `slew` is its own type

`hinge` and `slide` both carry `min` and `max` and both stop there. `slew` carries neither and turns
without end.

A slew could have been a hinge with its limits left out, and that would have been a worse format. An
absent field reads as *unknown*, and a consumer meeting a hinge with no limits has to guess whether
it is unlimited or whether the producer forgot. A distinct type cannot be misread: an implementer
seeing `slew` knows before reading any other field that this one goes right round, and a validator
can reject `min` or `max` appearing on one at all.

A consumer must not clamp a `slew`. An excavator that can swing half a turn and then has to come back
the way it came is not a machine anybody has driven.

Producers should wrap a slew's angle rather than let it accumulate; a value left to grow without
bound loses precision in the matrix it ends up in. `-π` and `+π` are the same pose, so the wrap is
not visible.

### 6.3 No speed, and no strength

Neither is in the format and neither will be. How fast a boom lifts and how hard it digs are the
properties of an engine and a hydraulic circuit, and a producer stating them would be stating what it
believes about its own machine — the thing §4.2 exists to prevent and the thing version 1 was
withdrawn for.

What the consumer has instead: every pivot, every axis, every limit, the geometry of every body and
its exact mass. Reach, swing arc, bucket capacity, breakout geometry and tipping moment all follow
from those. Whether that machine is *quick* is the consumer's ruling, and keeping it there is what
stops a hand-edited file from claiming to be strong.

### 6.4 `follower` — a member whose pose is forced

A hydraulic ram is pinned at both ends. It is not driven and it has no range of its own: where it
points and how far it extends are **consequences** of the two bodies it spans. Nothing downstream can
work that out, because nothing downstream knows the ram is pinned rather than welded.

```json
{ "id": "boom-ram", "type": "follower", "body": 5, "base": 1,
  "axis": [0,1,0],
  "ends": [ { "body": 1, "at": [0.20,0.48,0.14] },
            { "body": 2, "at": [0.74,0.91,0.14] } ] }
```

`ends[0].at` and `ends[1].at` are the two pin positions in machine space at rest, each carried by the
body named beside it. `axis` is the follower's own long axis, also in machine space at rest.

A consumer poses it last, after every other joint, by:

1. carrying each `at` through the motion of its own body, giving two current points;
2. aiming the body's `axis` along the line between them;
3. scaling the body along that axis so it spans the distance.

Only `body` and `base` are structural edges. The two `ends` are **constraints, not attachments**: a
follower's pins may name bodies anywhere in the machine, including its own `base`, without making
the joint graph anything other than the tree §8.4 requires. A validator checking for a second route
to the root must walk `body` and `base` only.

A follower never appears in an operator's controls, and a consumer that ignores followers entirely
still gets a working machine — one whose rams stay the length they were drawn. That is a reasonable
thing for a simple consumer to do, and a good reason for followers to be a distinct type rather than
a flag on a hinge.

### 6.5 What a consumer derives rather than reads

Three things a reader of version 2 might expect to find here, and does not, because the structure
already carries them:

- **Which bodies a joint carries.** Walk out from the joint's `body`, away from `base`, across the
  joint graph. Because a body is maximal (§1.5), the walk is exact.
- **Pose order.** A walk out from the fixed frame (§5.2), outermost last.
- **Braced joints.** A joint held solid at both ends has both ends in one body, so it is not written
  at all (§1.5).

---

## 7. Domains

A producer declares every domain its machine can operate in. A consumer admits the file if **any**
declared domain matches the arena it is loading. A missing or empty array means unrestricted.

| Value | Means |
|---|---|
| `land` | Surfaces — wheels, tracks, legs. |
| `air` | Flight — rotors, wings, thrust. |
| `sea` | Surface water. Treated as a surface domain. |
| `sub` | Below the surface. |

Version 1 accepted `ground` as an alias for `land`. Version 2 does not; write the four values above.

In version 1 the note that *"a machine with no rotor, no wing and no thruster should not declare
`air`"* could not be checked by anything. Since version 2 it can, and a validator must warn when a
declared domain has no component that could support it:

| Domain | Wants at least one of |
|---|---|
| `land` | `wheel` |
| `air` | `rotor`, `wing`, `thruster` |
| `sea` | `buoyancy`, plus `rotor`, `thruster` or `wheel` |
| `sub` | `buoyancy`, plus `rotor` or `thruster` |

This is a warning, not an error. A machine may be towed, dropped or carried.

---

## 8. Conformance

### 8.1 Minimum valid file

`format`, `version`, and a `render` block whose `materials`, `meshes` and `parts` are all present and
non-empty. Everything else has a default: no `component` means structure, no `density` means 1000, no
`fill` means 1, no `domain` means unrestricted, no `forward` means `[0,0,1]`.

No `bodies` means one rigid body holding every part; no `joints` means nothing articulates. A
version 2 file is therefore *almost* a valid version 3 file — but it is rejected anyway, on `version`
alone. Loading a file whose version you do not know is the fault §8.2 ends on.

A machine with no components at all is valid. It is an object, and an arena may do as it likes with it.

### 8.2 Consumers should be forgiving

An unknown weapon `class`, an unknown `tread`, or a namespaced extension type should degrade to a
default rather than refuse the file. A creation made by a newer producer ought to still load, just
without whatever is new.

The exceptions are `format`, `version`, a bare unknown component `type`, and an unknown joint
`type`. Those are errors, because silently loading a file whose meaning you do not know is worse than
refusing it.

A joint type is an error rather than a degradable unknown because there is no safe default. Treating
an unrecognised joint as rigid gives a machine that quietly does not work, and treating it as a hinge
gives one that moves wrongly. §4.3's vendor extensions exist for components, which a consumer can
safely fall back to structure; the joint vocabulary is closed and has no extension form.

A consumer that supports no joints at all is still conformant, and gets the machine in its rest pose.
It should say so rather than appear to work.

### 8.3 Producers should bake, not reference

Resolve your own part library down to triangles and numbers before writing. If a consumer needs to
understand your parts, the format has failed at its one job.

This applies to **assets**. Declaring a component from §4.1 is not referencing a part library: the
vocabulary is defined here and is the same for everyone. Bake the geometry; declare the function.

### 8.4 Validating

```bash
npx bgcf-validate yourfile.bgcf.json
```

The JSON Schema in `schema/bgcf-v3.schema.json` covers the shape. It is deliberately **stricter than
§8.2**: it rejects unknown fields, because its main job is to catch a typo (`radiuss`) in an editor,
and a typo is far more common than a field from the future. The runtime validator and real consumers
stay forgiving as §8.2 requires. Authoring is strict; consuming is lenient. A minor revision that adds
a field ships a new schema alongside it. The validator additionally checks
coherence — index bounds, `nrm`/`pos` length agreement, triangle indices inside their vertex buffer,
component fields against their type, domains against §7, winding consistency, whether computed volume is
plausible against the bounding box (§3.1.1), and whether the resulting mass implies a physically
possible overall density (§3.1.2).

Version 3 adds the structural checks, which are the ones a producer is most likely to get wrong:
that `bodies` partitions `render.parts` exactly (§5.1); that every `body`, `base` and `ends[].body`
is a real index; that at least one body is moved by no joint (§5.2); that no body is moved by two
joints at once; that the joint graph has no cycle, since a loop is a braced joint that should not
have been written at all (§1.5); that `axis` is unit length; that `min` is not above `max`; that `slew`
carries neither; and that a `follower`'s two pins are not on the same body, which would make its pose
constant and its declaration pointless. Those are the faults that actually break a consumer, and a schema cannot express
them.

---

## 9. Stability

Version 2 made this promise and version 3 breaks it, five days later, for the reasons in §0.4. That
is a poor advertisement for a promise, so here is the honest position rather than a repeat of it.

**What makes version 3 different from version 2 is that it can now describe a machine that works.**
Versions 1 and 2 were each withdrawn because something in them was wrong: version 1 let a producer
grade its own machine, and version 2 could not say that anything moved. Neither fault is still here,
and the second one is the last structural gap either producer has found.

- Fields will not change meaning within version 3.
- New component types and new fields on existing types may be added in a minor revision; a consumer
  that ignores what it does not recognise stays conformant.
- The **joint vocabulary is closed**. Driven process machinery — a trommel drum that runs rather than
  being aimed, a conveyor, a pump — is known to be coming and is deliberately absent, because no
  producer has built one yet and this format does not specify parts that do not exist. When it
  arrives it arrives as `component` types in a minor revision, on bodies that already have joints.
  It will not need a version 4.
- **No normalised, producer-relative figure will be added to this format.** If a quantity cannot be
  stated as a measurement or derived from geometry, it does not belong here.
