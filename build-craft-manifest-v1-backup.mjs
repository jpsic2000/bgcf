// Regenerate creations/manifest.json from whatever .bgcf.json files are in creations/.
// Run: node tools/build-craft-manifest.mjs
// The manifest is the SMALL file the engine fetches at boot. It carries only what the store needs to
// list and price a craft -- name, domain, archetype, armour and weapon count -- never mesh data. The
// heavy .bgcf.json is fetched only when a craft is actually flown.
import fs from 'node:fs';
import path from 'node:path';
const DIR = path.join(process.cwd(), 'creations');
const OUT = path.join(DIR, 'manifest.json');
// Craft already embedded in the engine. Listing them here would duplicate the catalogue.
const EMBEDDED = new Set(['iron-brute','red-raider','storm-falcon','abyss-hunter']);
// Curation lives here: archetype and the one-line "tell" the store shows. Anything not named gets
// 'stock' and no tell, which is a working default rather than a guess dressed up as a decision.
const CURATED = {
  // --- the premium tier -------------------------------------------------------------------------
  // name / archetype / the one line the store shows. Armour and weapon count are read from the file
  // itself, so a craft prices itself the moment it is dropped in.
  // AIR  (every air arena, and VOIDWAKE)
  'bulwark':     { name:'Bulwark',     arch:'brawler',     tell:'Armoured to the limit and three guns with it. Nothing disengages from it.' },
  'revenant':    { name:'Revenant',    arch:'brawler',     tell:'Heavy plating, two guns. Slow, and it does not care.' },
  'kestrel':     { name:'Kestrel',     arch:'interceptor', tell:'Armoured and still quick. Turns inside anything that can hurt it.' },
  // GROUND
  'ironclad':    { name:'Ironclad',    arch:'brawler',     tell:'A rolling wall with three barrels. Built to be shot at.' },
  'warden':      { name:'Warden',      arch:'brawler',     tell:'Plated and patient. Holds ground that lighter machines cannot.' },
  'lash':        { name:'Lash',        arch:'interceptor', tell:'Fast, plated, three guns. Hit and gone before the reply.' },
  // SUBSEA
  'leviathan':   { name:'Leviathan',   arch:'brawler',     tell:'The deep end of the catalogue. Armour, three guns, no hurry.' },
  'tiderunner':  { name:'Tiderunner',  arch:'brawler',     tell:'Heavy hull, two guns. Takes a beating down there.' },
  'marlin':      { name:'Marlin',      arch:'interceptor', tell:'Quick through the water and plated against the ones that are not.' },
  // --- already in creations/, from earlier exports ------------------------------------------------
  'rail-runner': { name:'Rail Runner', arch:'stock',       tell:'Long reach. Hits before it is in range to be hit.' },
  'scout-buggy': { name:'Scout Buggy', arch:'swarm',       tell:'Light and cheap. Brings friends.' },
  'sting-racer': { name:'Sting Racer', arch:'interceptor', tell:'Quick and brittle. Out-turns anything heavy.' },
};const out = [];      // purchasable craft, shown in the store
const core = [];     // the engine's own craft: demo contraptions and enemy rosters, never sold
for(const f of fs.readdirSync(DIR).filter(f=>f.endsWith('.bgcf.json')).sort()){
  const slug = f.replace(/\.bgcf\.json$/,'');
  if(EMBEDDED.has(slug)) continue;
  let c; try{ c = JSON.parse(fs.readFileSync(path.join(DIR,f),'utf8')); }
  catch(e){ console.warn('skip (unreadable):', f, e.message); continue; }
  if(!c || !c.render || !c.render.parts || !c.render.parts.length){ console.warn('skip (no render):', f); continue; }
  const fn = c.function || {};
  const kb = Math.round(fs.statSync(path.join(DIR,f)).size/1024);
  // core-<id>.bgcf.json carries an engine craft and MUST keep its original id: FOES, ENEMY_CRE, the
  // demo roster and every saved run all reference 'cre-air-int' and friends by name.
  if(slug.startsWith('core-')){
    core.push({ id:'cre-'+slug.slice(5), file:f, domain:c.domain||['land'], kb });
    continue;
  }
  const cur = CURATED[slug] || {};
  out.push({
    id:   'cre-ext-'+slug,
    file: f,
    name: cur.name || (c.meta && c.meta.name) || slug,
    domain: c.domain || ['land'],
    arch: cur.arch || 'stock',
    armourRaw: +(((fn.durability||{}).armourRaw)||0),
    weapons: ((fn.weapons)||[]).length || 1,
    tell: cur.tell || '',
    kb
  });
}
fs.writeFileSync(OUT, JSON.stringify({v:2, core, craft:out}, null, 1)+'\n');

// KEEP THE INLINED COPY IN STEP. The engine carries this manifest inline in a <script
// id="cremf"> block so the page costs no round trip to discover which craft to fetch, and a
// <head> script starts those fetches from it during parse. If this tool regenerated the file and
// left the inlined copy alone, the engine would prefetch yesterday's craft list and the mismatch
// would be silent -- the module falls back to a real fetch, so nothing breaks, it just quietly
// stops being fast. Every copy of the engine is rewritten, because they must stay one md5.
{
  const inline = JSON.stringify({v:2, core, craft:out});
  const roots = ['bg-named.html', 'battle-grounds.html', 'index.html',
                 '../jsico--Downloads/cb-deploy/bg-named.html',
                 '../jsico--Downloads/cb-deploy/index.html'];
  let done = 0;
  for(const f of roots){
    if(!fs.existsSync(f)) continue;
    const html = fs.readFileSync(f, 'utf8');
    const re = /(<script type="application\/json" id="cremf">)([\s\S]*?)(<\/script>)/;
    if(!re.test(html)){ console.warn('  no cremf block in', f, '- engine will fetch the manifest'); continue; }
    fs.writeFileSync(f, html.replace(re, '$1' + inline + '$3'));
    done++;
  }
  console.log('inlined manifest refreshed in', done, 'engine copies');
}
console.log('wrote', OUT, '-', core.length, 'core +', out.length, 'store craft,',
            Math.round(fs.statSync(OUT).size/1024*10)/10, 'KB');
const byDom = {};
for(const c of core){ for(const d of c.domain) byDom[d] = (byDom[d]||0) + c.kb; }
console.log('core craft fetched per arena domain:',
            Object.entries(byDom).map(([d,k])=>d+' '+k+' KB').join(' · '));
for(const c of core) console.log('  core  '+c.id.padEnd(16)+c.domain.join('/').padEnd(6)+c.kb+' KB');
for(const c of out)  console.log('  store '+c.id.padEnd(22)+c.domain.join('/').padEnd(6)+c.arch.padEnd(12)
  +'armour '+c.armourRaw+'  guns '+c.weapons+'  '+c.kb+' KB');
