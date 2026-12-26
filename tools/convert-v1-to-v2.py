#!/usr/bin/env python3
"""v1 -> v2 conversion for the shipped craft. Phase 3 option B: author the missing facts once, from
the geometry that is there, and print everything decided so it can be reviewed rather than trusted.

Rules, all visible in the report:
  materials  density from metal/rough -- steel, aluminium, rubber-ish, glass
  parts      fill by what the part is and how big it is (SPEC 3.1.2)
  wheels     role:wheel -> component, but ONLY the outer tyre of each stack; the inner hub is
             structure, or radius and count both double
  weapons    only the parts named by function.weapons[].part; other weapon-tagged parts are structure
  rotors     animate:spin on an air/sub craft -> rotor, axis from the animation, and the animate is
             dropped because v2 consumers drive rotors from their own simulation
  buoyancy   sub/sea craft get buoyancy on their largest enclosed part
"""
import json, math, os, sys, glob
from collections import defaultdict

SRC = '/mnt/user-data/uploads/sicoliai-battlegrounds/creations'
OUT = '/home/claude/conv/out'
os.makedirs(OUT, exist_ok=True)

def density_for(m):
    metal, rough = m.get('metal', 0), m.get('rough', 1)
    if m.get('alpha', 1) < 1:        return 2500, 'glass'
    if metal >= 0.5:                 return 7850, 'steel'
    if rough >= 0.75:                return 1100, 'rubber'
    return 2700, 'aluminium'

def tri_volume(pos, idx):
    v = 0.0
    for i in range(0, len(idx) - 2, 3):
        a, b, c = idx[i]*3, idx[i+1]*3, idx[i+2]*3
        ax,ay,az = pos[a],pos[a+1],pos[a+2]
        bx,by,bz = pos[b],pos[b+1],pos[b+2]
        cx,cy,cz = pos[c],pos[c+1],pos[c+2]
        v += ax*(by*cz-bz*cy) - ay*(bx*cz-bz*cx) + az*(bx*cy-by*cx)
    return abs(v/6.0)

def basis_det(T):
    a=(T[0],T[1],T[2]); b=(T[4],T[5],T[6]); c=(T[8],T[9],T[10])
    return abs(a[0]*(b[1]*c[2]-b[2]*c[1]) - a[1]*(b[0]*c[2]-b[2]*c[0]) + a[2]*(b[0]*c[1]-b[1]*c[0]))

def extent(mesh, T):
    xs=mesh['pos'][0::3]; ys=mesh['pos'][1::3]; zs=mesh['pos'][2::3]
    sx=math.dist((0,0,0),(T[0],T[1],T[2])); sy=math.dist((0,0,0),(T[4],T[5],T[6])); sz=math.dist((0,0,0),(T[8],T[9],T[10]))
    return ((max(xs)-min(xs))*sx, (max(ys)-min(ys))*sy, (max(zs)-min(zs))*sz)

def wheel_radius(e):
    """Radius is half the larger of the two extents across the axle; the axle extent is the smallest."""
    d = sorted(e)
    return round(max(d[1], d[2]) / 2, 4)

def fill_for(kind, vol):
    if kind == 'wheel':  return 0.30
    if kind == 'weapon': return 0.50
    if kind == 'rotor':  return 0.20
    # structure: big boxes in a builder are hollow, small fittings less so
    if vol > 0.40: return 0.05
    if vol > 0.10: return 0.08
    if vol > 0.02: return 0.15
    return 0.30

# Only an UPPER bound is a physical constraint. Nothing drivable has an overall density -- mass over
# bounding box -- above about 600 kg/m3. There is deliberately NO lower bound: an aircraft's box is
# mostly empty air between its wingtips and its rotor discs, so 40 kg/m3 is correct for one and
# forcing it up to a car's 150 would make every aircraft three times too heavy. (Which is exactly what
# a first attempt with a two-sided band did, to five craft.)
DENSITY_CAP = 600.0

def box_volume(doc, vols):
    """Bounding-box volume -- from `bounds` when it is there, otherwise computed, because the Robot
    Studio exports have no bounds and would otherwise be skipped silently."""
    b = doc.get('bounds')
    if b and 'min' in b and 'max' in b:
        return max(0.0, (b['max'][0]-b['min'][0]) * (b['max'][1]-b['min'][1]) * (b['max'][2]-b['min'][2]))
    r = doc['render']
    mn = [1e9]*3; mx = [-1e9]*3
    for pt in r['parts']:
        mesh = r['meshes'][pt['mesh']]; T = pt['transform']
        for k in range(0, len(mesh['pos']), 3):
            x, y, z = mesh['pos'][k:k+3]
            w = (T[0]*x+T[4]*y+T[8]*z+T[12], T[1]*x+T[5]*y+T[9]*z+T[13], T[2]*x+T[6]*y+T[10]*z+T[14])
            for a in range(3):
                mn[a] = min(mn[a], w[a]); mx[a] = max(mx[a], w[a])
    if mn[0] > 1e8: return 0.0
    return (mx[0]-mn[0]) * (mx[1]-mn[1]) * (mx[2]-mn[2])

def calibrate(doc, vols):
    """Scale every fill by one factor if the craft is denser than anything drivable, preserving the
    relative fills from fill_for(). Returns (factor, before, after) or None if it was already fine."""
    r = doc['render']
    mass = sum(vols[i] * p.get('fill', 1) * r['materials'][p['material']].get('density', 1000)
               for i, p in enumerate(r['parts']))
    bv = box_volume(doc, vols)
    if bv <= 1e-9 or mass <= 0: return None
    eff = mass / bv
    if eff <= DENSITY_CAP: return None
    k = DENSITY_CAP / eff
    for p in r['parts']:
        p['fill'] = round(min(1.0, max(0.005, p.get('fill', 1) * k)), 4)
    return (round(k, 3), round(eff), round(DENSITY_CAP))

def convert(path):
    d = json.load(open(path))
    name = os.path.basename(path)
    if d.get('version') != 1:
        return name, None, ['not version 1, skipped']
    r = d['render']; fn = d.get('function', {}) or {}
    dom = d.get('domain', []) or []
    notes = []

    # ---- materials ----
    for m in r['materials']:
        dens, label = density_for(m)
        m['density'] = dens
    notes.append('materials: ' + ', '.join(density_for(m)[1] for m in r['materials']))

    # ---- per-part volume, for fill and for picking the buoyancy host ----
    vols = []
    for p in r['parts']:
        mesh = r['meshes'][p['mesh']]
        vols.append(tri_volume(mesh['pos'], mesh['idx']) * basis_det(p['transform']))

    # ---- wheels: keep only the outer tyre of each (x,z,y) stack ----
    wheel_idx = [i for i, p in enumerate(r['parts']) if p.get('role') == 'wheel']
    stacks = defaultdict(list)
    for i in wheel_idx:
        T = r['parts'][i]['transform']
        stacks[(round(T[12], 3), round(T[13], 3), round(T[14], 3))].append(i)
    outer = set()
    detected_radius = {}
    for key, members in stacks.items():
        # the tyre is the member with the largest radius; the rest are hubs -> structure
        best = max(members, key=lambda i: wheel_radius(extent(r['meshes'][r['parts'][i]['mesh']], r['parts'][i]['transform'])))
        outer.add(best)
    if wheel_idx:
        notes.append(f'wheels: {len(wheel_idx)} tagged -> {len(outer)} wheels, {len(wheel_idx)-len(outer)} hubs to structure')

    # ---- untagged wheels: Robot Studio tags nothing, so find the discs on the ground ----
    # A wheel is a part that touches y=0, is thin on one axis, and round on the other two. The rule is
    # only ACCEPTED when the count it finds equals the v1 drive.units, so it is checked rather than
    # guessed -- and it is skipped entirely for craft that already tag their wheels.
    units = (fn.get('drive', {}) or {}).get('units', 0)
    dtype = (fn.get('drive', {}) or {}).get('type')
    if not wheel_idx and dtype == 'wheels' and units:
        cands = []
        for i, p in enumerate(r['parts']):
            if p.get('role'): continue
            mesh = r['meshes'][p['mesh']]; T = p['transform']
            mn = [1e9]*3; mx = [-1e9]*3
            for k in range(0, len(mesh['pos']), 3):
                x, y, z = mesh['pos'][k:k+3]
                w = (T[0]*x+T[4]*y+T[8]*z+T[12], T[1]*x+T[5]*y+T[9]*z+T[13], T[2]*x+T[6]*y+T[10]*z+T[14])
                for a in range(3):
                    mn[a] = min(mn[a], w[a]); mx[a] = max(mx[a], w[a])
            if mn[1] > 0.03: continue                       # not on the ground
            e = sorted(mx[a]-mn[a] for a in range(3))
            if e[1] <= 1e-6: continue
            if e[0] > e[1]*0.75: continue                   # not thin enough on one axis
            if abs(e[2]-e[1])/e[1] > 0.10: continue         # not round on the other two
            cands.append((i, round((e[1]+e[2])/4, 4)))
        if len(cands) == units:
            outer.update(i for i, _ in cands)
            for i, rad in cands:
                T = r['parts'][i]['transform']
                stacks[(round(T[12],3), round(T[13],3), round(T[14],3))].append(i)
                detected_radius[i] = rad
            notes.append(f'wheels: none tagged; found {len(cands)} ground discs, '
                         f'which MATCHES the declared drive.units of {units} -- accepted, r~{cands[0][1]}')
        elif cands:
            notes.append(f'wheels: none tagged; found {len(cands)} ground discs but drive.units says '
                         f'{units} -- REJECTED, left as structure')
        else:
            notes.append(f'wheels: none tagged and no ground discs found; drive.units says {units}')

    # ---- weapons: only the parts function.weapons[] actually names ----
    wlist = fn.get('weapons', []) or []
    wpart = {}
    for w in wlist:
        pi = w.get('part', -1)
        if isinstance(pi, int) and 0 <= pi < len(r['parts']):
            wpart[pi] = w
    orphan = [w for w in wlist if not (isinstance(w.get('part'), int) and 0 <= w['part'] < len(r['parts']))]
    tagged_w = [i for i, p in enumerate(r['parts']) if p.get('role') == 'weapon']
    if wlist:
        notes.append(f'weapons: {len(wlist)} declared, {len(wpart)} matched to a part, '
                     f'{len(tagged_w)-len(wpart) if tagged_w else 0} weapon-tagged parts to structure'
                     + (f', {len(orphan)} ORPHAN' if orphan else ''))

    # ---- rotors: animate:spin on something that flies or swims ----
    flies = any(x in dom for x in ('air', 'sub', 'sea'))
    rotor_idx = []
    if flies:
        for i, p in enumerate(r['parts']):
            a = p.get('animate')
            if a and a.get('type') == 'spin' and p.get('role') not in ('weapon',):
                rotor_idx.append(i)
    if rotor_idx:
        notes.append(f'rotors: {len(rotor_idx)} spinning parts -> rotor components, animate dropped')

    # ---- build v2 parts ----
    ground_stations = {(k[0], k[2]) for k in stacks}
    steered_all = len({round(z, 2) for _, z in ground_stations}) <= 1  # one axle: steer everything
    for i, p in enumerate(r['parts']):
        p.pop('role', None)
        kind = 'structure'
        if i in outer:
            e = extent(r['meshes'][p['mesh']], p['transform'])
            rad = detected_radius.get(i, wheel_radius(e))
            p['component'] = {'type': 'wheel', 'radius': rad,
                              'driven': True, 'steered': steered_all, 'tread': 'tyre'}
            kind = 'wheel'
        elif i in wpart:
            w = wpart[i]
            dirv = w.get('dir') or [0, 0, 1]
            L = math.hypot(*dirv) or 1
            comp = {'type': 'weapon', 'class': w.get('type', 'cannon'),
                    'dir': [round(c / L, 4) for c in dirv]}
            if w.get('pcol'): comp['colour'] = w['pcol']
            if w.get('name'): comp['name'] = w['name']
            p['component'] = comp
            kind = 'weapon'
        elif i in rotor_idx:
            a = p['animate']; ax = a.get('axis') or [0, 1, 0]
            L = math.hypot(*ax) or 1
            e = extent(r['meshes'][p['mesh']], p['transform'])
            p['component'] = {'type': 'rotor', 'radius': wheel_radius(e),
                              'axis': [round(c / L, 4) for c in ax]}
            p.pop('animate', None)
            kind = 'rotor'
        p['fill'] = fill_for(kind, vols[i])

    # ---- buoyancy for anything that goes in water ----
    if any(x in dom for x in ('sub', 'sea')):
        host = max(range(len(r['parts'])), key=lambda i: vols[i] if 'component' not in r['parts'][i] else -1)
        if 'component' not in r['parts'][host]:
            r['parts'][host]['component'] = {'type': 'buoyancy'}
            notes.append(f'buoyancy: on part {host} ({vols[host]:.3f} m3, the largest structure)')

    cal = calibrate(d, vols)
    if cal:
        k, before, after = cal
        notes.append(f'fill calibrated x{k} -- denser than anything drivable at {before} kg/m3, '
                     f'brought down to the {after} cap')

    d['version'] = 2
    d.pop('function', None)
    if 'forward' not in d: d['forward'] = [0, 0, -1]; notes.append('forward: absent, set to [0,0,-1] to match its siblings')
    d['source'] = {'app': (d.get('source') or {}).get('app', 'unknown'),
                   'appVersion': (d.get('source') or {}).get('appVersion', ''),
                   'exportedAt': (d.get('source') or {}).get('exportedAt', 0)}
    return name, d, notes

rows = []
for f in sorted(glob.glob(os.path.join(SRC, '*.bgcf.json'))):
    name, doc, notes = convert(f)
    if doc is None:
        print(f'-- {name}: {notes[0]}'); continue
    json.dump(doc, open(os.path.join(OUT, name), 'w'), separators=(',', ':'))
    rows.append((name, notes))

print(f'\nconverted {len(rows)} craft into {OUT}\n')
for name, notes in rows:
    print(f'{name}')
    for n in notes: print(f'    {n}')
