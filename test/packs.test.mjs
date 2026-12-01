// Plant packs: every pack plant is well formed, packs switch on and off per project, a plant
// already on a design still resolves with its pack off, and the European plants are judged
// sensibly by the advisor.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIBRARY, LIBRARY_BY_ID, PLANT_PACKS, CORE_PACK, CATEGORY_NAMES, setEnabledPacks, enabledPacks, activeSpecies, suggestedPacks } from '../src/lib/library.ts';
import { buildSiteClimate, advise } from '../src/lib/advisor.ts';
import { hedgeSpecies, guildSpecies } from '../src/lib/permaculture.ts';

const FIX = JSON.parse(fs.readFileSync(new URL('./fixtures/climates.json', import.meta.url)));
const sc = (k) => buildSiteClimate(FIX[k].climate, FIX[k].lat, {});
const status = (k, id) => advise(LIBRARY_BY_ID[id], sc(k), null, LIBRARY_BY_ID[id].pz[0], null).status;
const PRAGUE = { lat: 50.08, lon: 14.42 };

test('every plant in every pack is well formed, with an id no other pack uses', () => {
  const ids = new Set();
  for (const pack of PLANT_PACKS) {
    assert.ok(pack.name && pack.description && pack.species.length, `${pack.id} is empty`);
    for (const p of pack.species) {
      assert.ok(!ids.has(p.id), `duplicate ${p.id}`); ids.add(p.id);
      assert.ok(CATEGORY_NAMES[p.category], `${p.id} category ${p.category}`);
      assert.ok(p.pz.length, `${p.id} has no permaculture zone`);
      assert.ok(p.zoneMin <= p.zoneMax, `${p.id} zone range`);
      assert.ok(p.heightM > 0 && p.spreadM > 0 && p.leaf, `${p.id} size or colour`);
      if (p.life === 'annual') assert.ok(p.crop, `${p.id} annual without crop timing`);
      for (const t of [pack.description, p.name, p.notes, p.caution, ...p.functions, ...(p.varieties || []).map((v) => v.text)]) assert.ok(!t || !/[—–]/.test(t), `${p.id} has a long dash`);
      if (pack.id !== CORE_PACK) assert.equal(p.pack, pack.id);
    }
  }
  assert.equal(Object.keys(LIBRARY_BY_ID).length, ids.size, 'every plant can be looked up');
});

test('only switched-on packs are offered; the core library is always on', () => {
  try {
    assert.deepEqual(enabledPacks(), [CORE_PACK]);
    assert.equal(activeSpecies(), LIBRARY);
    assert.ok(!activeSpecies().some((s) => s.id === 'norwayspruce'));
    assert.ok(LIBRARY_BY_ID.norwayspruce, 'a pack plant still resolves with its pack off');

    setEnabledPacks(['eu-trees', 'no-such-pack']);
    assert.deepEqual(enabledPacks(), [CORE_PACK, 'eu-trees']);
    assert.ok(activeSpecies().some((s) => s.id === 'norwayspruce'));
    assert.ok(activeSpecies().some((s) => s.id === 'apple'), 'core stays on');
    assert.ok(!activeSpecies().some((s) => s.id === 'dogrose'));

    setEnabledPacks([]);
    assert.deepEqual(enabledPacks(), [CORE_PACK], 'the core cannot be switched off');
  } finally { setEnabledPacks(null); }
});

test('a new project in Europe starts with the European packs; elsewhere only the core', () => {
  assert.deepEqual(suggestedPacks(PRAGUE.lat, PRAGUE.lon), ['eu-trees', 'eu-hedgerow']);
  assert.deepEqual(suggestedPacks(FIX.london.lat, FIX.london.lon), ['eu-trees', 'eu-hedgerow']);
  assert.deepEqual(suggestedPacks(FIX.boulder.lat, FIX.boulder.lon), []);
  assert.deepEqual(suggestedPacks(null, null), []);
});

test('European trees: at home in London, out of place in Phoenix and Miami', () => {
  for (const id of ['norwayspruce', 'linden', 'englishoak', 'beech', 'hawthorn', 'dogrose']) assert.notEqual(status('london', id), 'no', `${id} in London`);
  for (const id of ['norwayspruce', 'beech', 'larch']) assert.equal(status('phoenix', id), 'no', `${id} in Phoenix`);
  assert.equal(status('miami', 'norwayspruce'), 'no');
  assert.equal(status('fairbanks', 'holly'), 'no', 'holly is not hardy in Alaska');
});

test('with the European packs on, hedgerows and guilds never pick a poisonous or weedy plant', () => {
  try {
    setEnabledPacks(['eu-trees', 'eu-hedgerow', 'ornamentals']);
    const fit = (id) => advise(LIBRARY_BY_ID[id], sc('london'), null, 2, null).status;
    const h = hedgeSpecies(9, fit, [], FIX.london);
    assert.ok(h.tall && h.low);
    for (const sp of [h.tall, h.low]) assert.ok(!['yew', 'cherrylaurel', 'thuja', 'box'].includes(sp.id), `${sp.id} in a hedgerow`);
    // in New Zealand, broom and lupin are weeds and must not be chosen
    const g = guildSpecies(LIBRARY_BY_ID.apple, 9, undefined, { lat: -41.3, lon: 174.8 });
    assert.ok(!g.some((m) => ['broom', 'lupin'].includes(m.species.id)), g.map((m) => m.species.id).join());
  } finally { setEnabledPacks(null); }
});
