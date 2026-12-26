#!/usr/bin/env python3
"""Convert a BGCF v2 creation to v3.

There is almost nothing to do, and that is the honest result rather than a
sign the converter is incomplete.

A v2 file cannot describe anything that moves, so every v2 creation is one
rigid body. SPEC 5.1 says an absent `bodies` means exactly that, so the
conversion adds no `bodies` array: writing one body holding every part would
say the same thing at greater length.

The only other v2->v3 change is `animate`, which v3 deletes (SPEC 0.3). A part
that spun for decoration becomes a `slew` joint between two bodies -- and that
needs a body partition this file does not have and a converter cannot invent.
Such a part is reported, not guessed at.
"""
import json, sys, pathlib

def convert(doc, where):
    notes = []
    if doc.get('format') != 'battlegrounds-creation':
        raise SystemExit('%s: not a BGCF file' % where)
    v = doc.get('version')
    if v == 3:
        notes.append('already version 3')
    elif v != 2:
        raise SystemExit('%s: version %r; this converts version 2 only' % (where, v))
    doc['version'] = 3

    spun = 0
    for p in doc.get('render', {}).get('parts', []):
        if p.pop('animate', None) is not None:
            spun += 1
    if spun:
        notes.append('dropped `animate` from %d part(s): a decorative spin is a slew joint '
                     'in v3, and the body partition it needs is not in a v2 file. Re-export '
                     'from the producer to get it back.' % spun)
    if 'bodies' not in doc:
        notes.append('one rigid body (no `bodies`: SPEC 5.1 default)')
    return doc, notes

if __name__ == '__main__':
    args = sys.argv[1:]
    if len(args) < 2:
        raise SystemExit('usage: convert-v2-to-v3.py <outdir> <file.bgcf.json> ...')
    out = pathlib.Path(args[0]); out.mkdir(parents=True, exist_ok=True)
    for f in args[1:]:
        src = pathlib.Path(f)
        doc, notes = convert(json.loads(src.read_text(encoding='utf-8')), src.name)
        (out / src.name).write_text(json.dumps(doc, indent=1) + '\n', encoding='utf-8')
        print('%-28s %s' % (src.name, '; '.join(notes)))
