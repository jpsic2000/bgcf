#!/usr/bin/env python3
"""The schema and the validator are separate artifacts and can drift apart.
This asserts they agree: the schema must accept every valid example, and must
reject the shape-level mutations (the ones a schema can express)."""
import json, copy, sys
from jsonschema import Draft202012Validator

schema = json.load(open('schema/bgcf-v3.schema.json'))
Draft202012Validator.check_schema(schema)
V = Draft202012Validator(schema)
print('schema is itself valid (draft 2020-12)\n')

ok = True
for f in ['examples/minimal.bgcf.json', 'examples/red-raider.bgcf.json',
          'examples/turntable-arm.bgcf.json']:
    d = json.load(open(f))
    errs = sorted(V.iter_errors(d), key=lambda e: e.path)
    if errs:
        ok = False
        print(f'  FAIL  {f} should validate but does not:')
        for e in errs[:6]: print(f'        {list(e.path)}: {e.message[:140]}')
    else:
        print(f'  pass  {f} validates')

BASE = json.load(open('examples/red-raider.bgcf.json'))

def mut(name, fn):
    d = copy.deepcopy(BASE); fn(d)
    bad = list(V.iter_errors(d))
    global ok
    if bad: print(f'  pass  rejected: {name}')
    else:   ok = False; print(f'  FAIL  accepted (should reject): {name}')

print()
mut('version 1',                      lambda d: d.__setitem__('version', 1))
mut('format wrong',                   lambda d: d.__setitem__('format', 'nope'))
mut('function block present',         lambda d: d.__setitem__('function', {'drive': {}}))
mut('v1 role on a part',              lambda d: d['render']['parts'][1].__setitem__('role', 'wheel'))
mut('bare unknown component type',    lambda d: d['render']['parts'][1].__setitem__('component', {'type': 'grappler'}))
mut('wheel without radius',           lambda d: d['render']['parts'][1]['component'].pop('radius'))
mut('wheel radius a string',          lambda d: d['render']['parts'][1]['component'].__setitem__('radius', '0.42'))
mut('wheel radius zero',              lambda d: d['render']['parts'][1]['component'].__setitem__('radius', 0))
mut('bad tread value',                lambda d: d['render']['parts'][1]['component'].__setitem__('tread', 'caterpillar'))
mut('control axis not an enum',       lambda d: d['render']['parts'][1].__setitem__('component', {'type': 'control', 'axis': 'up'}))
mut('weapon without dir',             lambda d: d['render']['parts'][6]['component'].pop('dir'))
mut('unknown field on a component',   lambda d: d['render']['parts'][1]['component'].__setitem__('grip', 0.9))
mut('fill above 1',                   lambda d: d['render']['parts'][0].__setitem__('fill', 1.5))
mut('negative density',               lambda d: d['render']['materials'][0].__setitem__('density', -1))
mut('transform of the wrong length',  lambda d: d['render']['parts'][0].__setitem__('transform', [1, 0, 0]))
mut('empty parts array',              lambda d: d['render'].__setitem__('parts', []))
mut('unknown root field',             lambda d: d.__setitem__('powerRaw', 0.7))
mut('unknown domain',                 lambda d: d.__setitem__('domain', ['orbit']))
mut('v1 ground alias',                lambda d: d.__setitem__('domain', ['ground']))
mut('albedo out of range',            lambda d: d['render']['materials'][0].__setitem__('albedo', [2, 0, 0]))

print()
# the one case the schema must ACCEPT where the validator only warns
d = copy.deepcopy(BASE)
d['render']['parts'][1]['component'] = {'type': 'acme:grappler', 'reach': 4}
if list(V.iter_errors(d)):
    ok = False; print('  FAIL  schema rejected a vendor extension; it must load as structure')
else:
    print('  pass  accepted: vendor-namespaced extension')


# ---- version 3 shapes. The v2 base has no bodies or joints, so these need their own. ----
RIG = json.load(open('examples/turntable-arm.bgcf.json'))

def mut3(name, fn):
    d = copy.deepcopy(RIG); fn(d)
    bad = list(V.iter_errors(d))
    global ok
    if bad: print(f'  pass  rejected: {name}')
    else:   ok = False; print(f'  FAIL  accepted (should reject): {name}')

print()
mut3('joints without bodies',        lambda d: d.pop('bodies'))
mut3('a joint with no id',           lambda d: d['joints'][0].pop('id'))
mut3('a joint with no type',         lambda d: d['joints'][0].pop('type'))
mut3('a joint with no base',         lambda d: d['joints'][0].pop('base'))
mut3('an unknown joint type',        lambda d: d['joints'][0].__setitem__('type', 'ballscrew'))
mut3('a joint body that is not an integer', lambda d: d['joints'][0].__setitem__('body', 1.5))
mut3('a negative body index',        lambda d: d['joints'][0].__setitem__('body', -1))
mut3('an unknown field on a joint',  lambda d: d['joints'][0].__setitem__('speed', 0.8))
mut3('an unknown field on a body',   lambda d: d['bodies'][0].__setitem__('mass', 800))
mut3('a body with no parts',         lambda d: d['bodies'][0].pop('parts'))
mut3('a body with an empty parts array', lambda d: d['bodies'][0].__setitem__('parts', []))
mut3('a hinge axis of the wrong length',  lambda d: d['joints'][1].__setitem__('axis', [0, 1]))
mut3('animate, removed in version 3', lambda d: d['render']['parts'][0].__setitem__('animate', {'type': 'spin'}))

print(f"\nschema/validator agreement: {'OK' if ok else 'MISMATCH'}")
sys.exit(0 if ok else 1)
