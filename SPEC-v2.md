# Battlegrounds Creation Format — version 2

A BGCF file is a single UTF-8 JSON object describing one finished machine: its triangle geometry, its
materials, a transform for every part, and a declaration of which parts do something and what they
physically are. It references no external files.

Extension: `.bgcf.json`
Media type: `model/vnd.bgcf+json`

A readable version of this document is published at <https://sicolistudios.com/format/>.

---

## 0. What changed in version 2, and why

Version 1 let a producer **state what its machine could do**: `drive.powerRaw`, `drive.turnRaw`,
`durability.massRaw` — normalised figures described in the spec itself as "a normalised figure a
producer believes about its own machine".

That made the interesting half of the format unusable by anyone else. A stranger reading
`powerRaw: 0.7` has no way to know what 0.7 means without reverse-engineering the producer's internal
scale, and a number with a unit bolted on would have been worse: it would have looked authoritative
while still being a guess.

The flaw is visible in version 1's own example files. `red-raider.bgcf.json` declares
`drive: { type: "wheels", units: 4 }` and **does not tag a single one of its thirteen parts as a
wheel**. A consumer is told there are four wheels and given no way to find them, no radius, no
wheelbase and no track width. The claim floats free of the geometry it is supposed to describe.

Version 2 removes every normalised figure from the format. In their place:

1. **Parts declare what they are** — a wheel, a rotor, a wing, a weapon — using a vocabulary that
   belongs to this format, not to any producer, with only measurements the producer genuinely knows.
2. **Materials declare density.** Mass is then computed from the geometry that is already in the
   file, exactly, by any consumer.
3. **The `function` block is gone.** Everything it carried is now either a component declaration or
   derivable from geometry already present.

The consumer decides what a driven wheel is worth. The file no longer gets a vote.

### 0.1 This refines §6.3 of version 1; it does not reverse it

Version 1 §6.3 said: *"Resolve your own part library down to triangles and numbers before writing. If
a consumer needs to understand your parts, the format has failed at its one job."*

That rule stands and is restated in §6.3 below. It is about **assets**. A consumer must never need to
know what "Invention Lab Motor Mk3" is, and geometry is still baked to triangles with nothing
referenced externally.

A component declaration is not a producer's part library. The vocabulary in §4 is closed, defined
here, and the same for every producer. Baking geometry and declaring function are different things,
and version 1 conflated them.

### 0.2 Version 1 is withdrawn

Version 1 was never consumed outside its originating studio. It is withdrawn rather than deprecated:
version 2 is not backward compatible, and a consumer should reject `version: 1` rather than attempt a
partial read. §7 sets the stability promise that begins here instead.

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

In version 2 it carries a second job. A component's position *is* its part's transform: four wheels
declared at the corners describe a wheelbase and a track width, and four declared in a line describe
something that will not corner. A baked transform destroys that.

### 1.4 Indices, not copies

Meshes and materials are shared by index. A machine with forty identical bolts stores one bolt mesh
and forty parts that point at it. Producers should deduplicate; consumers should assume the same mesh
will be referenced many times.

### 1.5 Numbers are rounded

Producers round to a few decimal places before writing. Files are meant to be diffable and small, not
bit-exact.

---

## 2. Root

| Field | Type | Required | Notes |
|---|---|---|---|
| `format` | string | yes | Always `"battlegrounds-creation"`. A consumer should reject anything else. |
| `version` | integer | yes | `2`. A consumer should reject `1`; see §0.2. |
| `source` | object | no | `app`, `appVersion`, `exportedAt` (epoch ms). **Diagnostic only** — never read it to decide behaviour. |
| `meta` | object | no | `name`, `author`. `author` is `null` unless the producer has a signed-in user. |
| `domain` | string[] | no | Where the machine can operate. See §5. Absent or empty means unrestricted. |
| `forward` | number[3] | no | Facing in machine space. Defaults to `[0,0,1]`. |
| `bounds` | object | no | `min` and `max` corners of the axis-aligned box, after §1.2 is applied. |
| `render` | object | **yes** | See §3. |

There is no `function` block. See §0.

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
| `animate` | object | no | `{ "type": "spin", "axis": [x,y,z], "rate": n }` — decorative rotation in the part's own space. |

The version 1 `role` field is replaced by `component`.

`animate` is for decoration only. A consumer already knows that a driven wheel and a rotor turn, and
animates them from its own simulation; a producer should not also declare a fixed `spin` rate for
them. Use `animate` for things that spin because they look good — a vent fan, a dish, a beacon.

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

## 5. Domains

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
`air`"* could not be checked by anything. In version 2 it can, and a validator must warn when a
declared domain has no component that could support it:

| Domain | Wants at least one of |
|---|---|
| `land` | `wheel` |
| `air` | `rotor`, `wing`, `thruster` |
| `sea` | `buoyancy`, plus `rotor`, `thruster` or `wheel` |
| `sub` | `buoyancy`, plus `rotor` or `thruster` |

This is a warning, not an error. A machine may be towed, dropped or carried.

---

## 6. Conformance

### 6.1 Minimum valid file

`format`, `version`, and a `render` block whose `materials`, `meshes` and `parts` are all present and
non-empty. Everything else has a default: no `component` means structure, no `density` means 1000, no
`fill` means 1, no `domain` means unrestricted, no `forward` means `[0,0,1]`.

A machine with no components at all is valid. It is an object, and an arena may do as it likes with it.

### 6.2 Consumers should be forgiving

An unknown weapon `class`, an unknown `tread`, or a namespaced extension type should degrade to a
default rather than refuse the file. A creation made by a newer producer ought to still load, just
without whatever is new.

The exceptions are `format`, `version`, and a bare unknown component `type`. Those are errors, because
silently loading a file whose meaning you do not know is worse than refusing it.

### 6.3 Producers should bake, not reference

Resolve your own part library down to triangles and numbers before writing. If a consumer needs to
understand your parts, the format has failed at its one job.

This applies to **assets**. Declaring a component from §4.1 is not referencing a part library: the
vocabulary is defined here and is the same for everyone. Bake the geometry; declare the function.

### 6.4 Validating

```bash
npx bgcf-validate yourfile.bgcf.json
```

The JSON Schema in `schema/bgcf-v2.schema.json` covers the shape. It is deliberately **stricter than
§6.2**: it rejects unknown fields, because its main job is to catch a typo (`radiuss`) in an editor,
and a typo is far more common than a field from the future. The runtime validator and real consumers
stay forgiving as §6.2 requires. Authoring is strict; consuming is lenient. A minor revision that adds
a field ships a new schema alongside it. The validator additionally checks
coherence — index bounds, `nrm`/`pos` length agreement, triangle indices inside their vertex buffer,
component fields against their type, domains against §5, winding consistency, whether computed volume is
plausible against the bounding box (§3.1.1), and whether the resulting mass implies a physically
possible overall density (§3.1.2). Those are the faults that actually break a consumer, and a schema cannot express
them.

---

## 7. Stability

Version 2 is the first version intended for consumers outside the studio that wrote it, and is where
the stability promise begins.

- Fields will not change meaning within version 2.
- New component types and new fields on existing types may be added in a minor revision; a consumer
  that ignores what it does not recognise stays conformant.
- **No normalised, producer-relative figure will be added to this format.** If a quantity cannot be
  stated as a measurement or derived from geometry, it does not belong here.
