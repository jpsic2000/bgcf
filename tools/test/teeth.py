#!/usr/bin/env python3
"""Break the reference file one way at a time and insist the validator notices.
A check that cannot fail is decoration, so every mutation below is asserted to produce
a specific severity and a specific phrase."""
import json, subprocess, copy, sys, tempfile, os, re

BASE = json.load(open('examples/red-raider.bgcf.json'))

def run(doc):
    with tempfile.NamedTemporaryFile('w', suffix='.bgcf.json', delete=False, dir='/tmp') as f:
        json.dump(doc, f); path = f.name
    try:
        p = subprocess.run(['node', 'bin/bgcf-validate.mjs', path],
                           capture_output=True, text=True)
        return p.stdout
    finally:
        os.unlink(path)

def errs(out):  return [l.strip()[7:].strip() for l in out.splitlines() if l.strip().startswith('ERROR')]
def warns(out): return [l.strip()[5:].strip() for l in out.splitlines() if l.strip().startswith('warn')]

CASES = []
def case(name, sev, phrase):
    def deco(fn):
        CASES.append((name, sev, phrase, fn)); return fn
    return deco

# ---- root ----------------------------------------------------------------
@case('format wrong', 'ERROR', 'battlegrounds-creation')
def _(d): d['format'] = 'something-else'

@case('version 1', 'ERROR', 'withdrawn')
def _(d): d['version'] = 1

@case('function block present', 'ERROR', 'removed in version 2')
def _(d): d['function'] = {'drive': {'type': 'wheels', 'units': 4, 'powerRaw': 0.7}}

@case('v1 role on a part', 'ERROR', 'replaced by `component`')
def _(d): d['render']['parts'][1]['role'] = 'wheel'

# ---- component vocabulary -------------------------------------------------
@case('bare unknown component type', 'ERROR', 'not an extension')
def _(d): d['render']['parts'][1]['component'] = {'type': 'grappler'}

@case('vendor-namespaced type loads', 'warn', 'vendor extension')
def _(d): d['render']['parts'][1]['component'] = {'type': 'acme:grappler'}

@case('wheel without radius', 'ERROR', 'required on a wheel')
def _(d): del d['render']['parts'][1]['component']['radius']

@case('wheel radius negative', 'ERROR', 'positive number')
def _(d): d['render']['parts'][1]['component']['radius'] = -0.4

@case('wheel radius a string', 'ERROR', 'positive number')
def _(d): d['render']['parts'][1]['component']['radius'] = '0.42'

@case('wheel driven not a boolean', 'ERROR', 'true or false')
def _(d): d['render']['parts'][1]['component']['driven'] = 'yes'

@case('bad tread value', 'ERROR', 'tyre')
def _(d): d['render']['parts'][1]['component']['tread'] = 'caterpillar'

@case('rotor without axis', 'ERROR', 'required on a rotor')
def _(d): d['render']['parts'][1]['component'] = {'type': 'rotor', 'radius': 1.2}

@case('control axis not an enum', 'ERROR', 'pitch')
def _(d): d['render']['parts'][1]['component'] = {'type': 'control', 'axis': 'up'}

@case('weapon without dir', 'ERROR', 'required on a weapon')
def _(d): del d['render']['parts'][6]['component']['dir']

@case('weapon dir is a zero vector', 'ERROR', 'no direction')
def _(d): d['render']['parts'][6]['component']['dir'] = [0, 0, 0]

@case('weapon dir not unit length', 'warn', 'unit vector')
def _(d): d['render']['parts'][6]['component']['dir'] = [0, 0, 3]

@case('unknown field on a component', 'warn', 'not a field of a wheel')
def _(d): d['render']['parts'][1]['component']['grip'] = 0.9

@case('animate, removed in version 3', 'ERROR', 'removed in version 3')
def _(d): d['render']['parts'][1]['animate'] = {'type': 'spin', 'axis': [1, 0, 0], 'rate': 4}

# ---- geometry coherence ---------------------------------------------------
@case('triangle index past the vertex buffer', 'ERROR', 'outside the')
def _(d): d['render']['meshes'][0]['idx'][0] = 99999

@case('normals not matching positions', 'ERROR', 'does not match pos length')
def _(d): d['render']['meshes'][0]['nrm'] = d['render']['meshes'][0]['nrm'][:-3]

@case('part points at a mesh that is not there', 'ERROR', 'index into render.meshes')
def _(d): d['render']['parts'][0]['mesh'] = 7

@case('part points at a material that is not there', 'ERROR', 'index into render.materials')
def _(d): d['render']['parts'][0]['material'] = 9

@case('non-affine transform', 'warn', 'expected 1 for an affine matrix')
def _(d): d['render']['parts'][0]['transform'][15] = 2

@case('mesh wound inside out', 'warn', 'wound inside out')
def _(d):
    m = d['render']['meshes'][0]
    for i in range(0, len(m['idx']), 3):
        m['idx'][i + 1], m['idx'][i + 2] = m['idx'][i + 2], m['idx'][i + 1]

# ---- mass, sections 3.1.1 / 3.1.2 ----------------------------------------
@case('negative density', 'ERROR', 'positive number')
def _(d): d['render']['materials'][0]['density'] = -1

@case('unphysical density', 'warn', 'outside anything physical')
def _(d): d['render']['materials'][0]['density'] = 50000

@case('fill above 1', 'ERROR', 'from 0 to 1')
def _(d): d['render']['parts'][0]['fill'] = 1.5

@case('fill missing on a big dense part', 'warn', 'solid billet')
def _(d): del d['render']['parts'][0]['fill']

@case('the 24-tonne mistake', 'warn', 'Almost nothing drivable is that dense')
def _(d):
    for p in d['render']['parts']: p.pop('fill', None)

@case('density forgotten everywhere', 'warn', 'lighter than balsa')
def _(d):
    for m in d['render']['materials']: m.pop('density', None)
    for p in d['render']['parts']: p['fill'] = 0.01

# ---- domains, cross-examined ---------------------------------------------
@case('claims air with nothing that lifts', 'warn', 'no rotor, wing, thruster')
def _(d): d['domain'] = ['air']

@case('claims sub with no buoyancy', 'warn', 'no buoyancy component')
def _(d): d['domain'] = ['sub']

@case('v1 ground alias', 'ERROR', 'version 1 alias')
def _(d): d['domain'] = ['ground']

# ---- conventions ----------------------------------------------------------
@case('declared bounds disagree with the geometry', 'warn', 'disagrees with the geometry')
def _(d): d['bounds']['max'][1] = 9.0

@case('machine floating above the ground', 'warn', 'lowest point at y = 0')
def _(d): d['bounds']['min'][1] = 0.4

@case('footprint off centre', 'warn', 'centres it on x = z = 0')
def _(d): d['bounds']['min'][0] = 2.0; d['bounds']['max'][0] = 5.0

@case('forward not a unit vector', 'warn', 'expected a unit vector')
def _(d): d['forward'] = [0, 0, 5]

# --------------------------------------------------------------------------
clean = run(BASE)
ok = True
if errs(clean):
    print('!! the reference file itself does not validate:'); [print('   ', e) for e in errs(clean)]
    ok = False
else:
    print(f'reference file clean: 0 errors, {len(warns(clean))} warnings\n')

passed = failed = 0
for name, sev, phrase, fn in CASES:
    d = copy.deepcopy(BASE)
    fn(d)
    out = run(d)
    pool = errs(out) if sev == 'ERROR' else warns(out)
    hit = any(phrase.lower() in m.lower() for m in pool)
    # a warning-level case must not be promoted to an error
    if sev == 'warn' and any(phrase.lower() in e.lower() for e in errs(out)):
        hit = False
    if hit:
        passed += 1
        print(f'  pass  {sev:5s}  {name}')
    else:
        failed += 1; ok = False
        print(f'  FAIL  {sev:5s}  {name}')
        print(f'        wanted {sev} containing {phrase!r}')
        for m in (errs(out) + warns(out))[:6]: print(f'        got: {m[:120]}')

print(f'\nteeth: {passed}/{passed + failed} mutations caught')
sys.exit(0 if ok and failed == 0 else 1)
