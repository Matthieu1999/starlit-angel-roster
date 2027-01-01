// Invented data only. Run: node --test
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { baseStats, buildState, connect } from '../mod/game.mjs';
import { arrange, essenceCost, essenceLines, essenceOffer, FILTERS, forecast, forecastAll, listRoster, raidGoal, runQueue, SAFE_CHANCE, saferPack, SORTS, winChance } from '../mod/roster.mjs';
import { duration, TEXTS } from '../mod/text.mjs';
import { inspect } from '../tools/release.mjs';

// A tiny stand-in for the game: 4 solo angels, damage = attack, plus 100% per equipped angel.
const angels = [10, 100, 1000, 10000].map((total, index) => ({ order: index + 1, angelOrder: index + 1, total }));
const definition = { base: 4, angels, raid: [2, 3, 5].map((members, index) => ({ angelOrder: index + 1, members })) };
const special = new Set(['angel']);
const bestOf = (satellite, id) => satellite.byUnit[id]?.best || 0;
const isRaidMember = (satellite, id) => bestOf(satellite, id) >= 4 && !special.has(id);
const game = {
  satelliteDefinition: () => definition,
  satelliteBest: bestOf,
  satelliteAttempts: (satellite, id) => satellite.byUnit[id]?.attempts || 0,
  satelliteEquipped: (satellite, id) => angels[(satellite.byUnit[id]?.equipped || 0) - 1] || null,
  isRaidMember,
  raidMemberIds: (satellite) => Object.keys(satellite.byUnit).filter((id) => isRaidMember(satellite, id)),
  getPermanentBonuses: ({ permanentItemUses: used = {} }) => ({ attack: (used.attack_up || 0) * 100, speed: used.speed_up || 0, critRate: (used.crit_rate_up || 0) * 0.02, critMult: (used.crit_mult_up || 0) * 0.01 }),
  permanentItemRoom: (unit) => Math.round((100 - unit.baseCritRate) * 50) - (unit.permanentItemUses?.crit_rate_up || 0),
  brokenSeals: () => 0,
  dailyElixirs: (seals) => ({ attack_up: seals * 20, speed_up: seals * 5 }),
  soloReach: (state, unit, stats) => stats.attack * (1 + (state.satellite.byUnit[unit.id]?.equipped || 0)),
  soloFight: (state, unit, stats, random) => game.soloReach(state, unit, stats) * (0.5 + random()),
  commitSatelliteResult(state, id, totalDamage) {
    const entry = (state.satellite.byUnit[id] ||= { best: 0, equipped: 0, attempts: 0 });
    const defeated = angels.filter((angel) => totalDamage >= angel.total).length;
    const record = defeated > entry.best;
    const equippedNow = record && (!entry.equipped || entry.equipped === entry.best);
    entry.attempts += 1;
    if (record) entry.best = defeated;
    if (equippedNow) entry.equipped = defeated;
    return { totalDamage, record, equippedNow, best: entry.best, complete: defeated >= 4 };
  },
  migrateSaveData: (save) => structuredClone(save),
  normalizeSatelliteState: (raw) => ({ byUnit: raw?.byUnit || {}, raid: raw?.raid || {} }),
  applyAsterismReach: () => false,
  migrateUnitEquipment: () => false,
};
const asset = (id, attack, more) => ({ id, rare: 1, attack, speed: 200, critRate: 5, critMult: 2, elements: ['light'], trait: { type: 'x' }, ...more });
const make = (assets, units, byUnit = {}) => buildState(game, { units, satellite: { byUnit } }, assets);

test('lists each owned character once, with the saved record', () => {
  const state = make([asset('a', 1), asset('b', 1), asset('c', 1)], { a: { constellation: 4 }, b: { constellation: 0 }, c: { constellation: 1 } }, { a: { best: 2, equipped: 1, attempts: 3 } });
  assert.deepEqual(listRoster(game, state, (id) => id.toUpperCase()), [
    { id: 'a', name: 'A', rare: 1, level: 4, best: 2, equipped: 1, tried: true, inRaid: false },
    { id: 'c', name: 'C', rare: 1, level: 1, best: 0, equipped: 0, tried: false, inRaid: false },
  ]);
});

test('no save yet gives an empty roster', () => {
  assert.deepEqual(listRoster(game, buildState(game, null, [asset('a', 1)]), String), []);
});

test('fights again while a new angel gets equipped, then stops', () => {
  const state = make([asset('a', 60)], { a: { constellation: 1 } });
  // 60 beats angel 1; with it 120 beats angel 2; with that 180 beats nothing new.
  assert.deepEqual(forecast(game, state, state.units.a), { best: 2, fights: 3, wins: 2, damage: 180, share: 0.018 });
});

test('does not fight again when the player wears another angel on purpose', () => {
  const state = make([asset('a', 600)], { a: { constellation: 1 } }, { a: { best: 2, equipped: 1, attempts: 2 } });
  // 1200 beats angel 3, but the game leaves angel 1 on, so a second fight would change nothing.
  assert.deepEqual(forecast(game, state, state.units.a), { best: 3, fights: 1, wins: 1, damage: 1200, share: 0.12 });
});

test('a finished character needs no fight, and an estimate never lowers a record', () => {
  const state = make([asset('a', 1), asset('b', 1)], { a: { constellation: 1 }, b: { constellation: 1 } }, { a: { best: 4, equipped: 4, attempts: 1 }, b: { best: 2, equipped: 2, attempts: 1 } });
  assert.deepEqual(forecast(game, state, state.units.a), { best: 4, fights: 0, wins: 0, share: 1 });
  assert.equal(forecast(game, state, state.units.b).best, 2);
});

test('estimating changes neither the state nor the save', async () => {
  const save = { units: { a: { constellation: 1 }, b: { constellation: 2 } }, satellite: { byUnit: { a: { best: 1, equipped: 1, attempts: 1 } } } };
  const saveBefore = structuredClone(save);
  const state = buildState(game, save, [asset('a', 60), asset('b', 60)]);
  const before = structuredClone(state);
  const seen = [];
  assert.equal(await forecastAll(game, state, (id) => seen.push(id)), true);
  assert.deepEqual(seen, ['a', 'b']);
  assert.deepEqual(state, before);
  assert.deepEqual(save, saveBefore);
});

test('works in slices and stops when asked', async () => {
  const state = make([asset('a', 1), asset('b', 1), asset('c', 1)], { a: { constellation: 1 }, b: { constellation: 1 }, c: { constellation: 1 } });
  const stop = new AbortController();
  const seen = [];
  let pauses = 0;
  const pause = async () => { pauses += 1; if (pauses === 2) stop.abort(); };
  assert.equal(await forecastAll(game, state, (id) => seen.push(id), { signal: stop.signal, sliceMs: 0, pause }), false);
  assert.deepEqual(seen, ['a', 'b']);
});

test('base stats follow level and essences, crit rate is capped', () => {
  const unit = asset('a', 100, { constellation: 999, permanentItemUses: { attack_up: 10000, crit_rate_up: 10000, crit_mult_up: 10000, speed_up: 10000 } });
  assert.deepEqual(baseStats(game, unit), { attack: (100 + 1e6) * 101, speed: 10200, critRate: 100, critMult: 102 });
  assert.equal(baseStats(game, asset('a', 100, { constellation: 1 })).attack, 100);
});

test('finds the smallest essence pack, fewer for speed and none past full critical chance', async () => {
  const state = make([asset('a', 60, { critRate: 99.98 })], { a: { constellation: 1, permanentItemUses: { attack_up: 1 } } }, { a: { best: 2, equipped: 2, attempts: 1 } });
  // 160 attack with angel 2 on gives 480; angel 3 needs 1000, so 334 attack: 2 more essences.
  assert.deepEqual(await essenceCost(game, state, state.units.a, 3), { attack_up: 2, crit_rate_up: 1, crit_mult_up: 2, speed_up: 1 });
  assert.equal(state.units.a.permanentItemUses.attack_up, 1);
  assert.equal(await essenceCost(game, state, state.units.a, 5), null);
});

test('offers what the stock allows, never more', () => {
  // 1,000 damage are needed for angel 3. Each attack essence adds 100, and the angel won on the way adds 100%.
  const state = make([asset('a', 20)], { a: { constellation: 1 } });
  const before = structuredClone(state);
  const offer = (pack, stock) => essenceOffer(game, state, state.units.a, { target: 3, pack }, { attack_up: 0, crit_rate_up: 0, crit_mult_up: 0, speed_up: 0, ...stock });
  const pack = { attack_up: 10, crit_rate_up: 3, crit_mult_up: 10, speed_up: 2 };
  assert.deepEqual(offer(pack, { attack_up: 50, crit_rate_up: 3, crit_mult_up: 10, speed_up: 9 }), { uses: pack, isWhole: true, reaches: true, from: 0.04, to: 1 });
  const part = offer(pack, { attack_up: 1, speed_up: 9 });
  assert.deepEqual([part.uses, part.isWhole, part.reaches], [{ attack_up: 1, crit_rate_up: 0, crit_mult_up: 0, speed_up: 2 }, false, false]);
  assert.ok(part.to > part.from && part.to < 1);
  assert.equal(offer(pack, {}), null);
  assert.equal(offer(null, { attack_up: 50 }), null);
  assert.deepEqual(state, before);
});

test('after a lost fight, finds what makes the next one safer', async () => {
  // Simulated damage goes from half to one and a half times the estimate.
  const chance = (attack) => { const one = make([asset('a', attack)], { a: { constellation: 1 } }); return winChance(game, one, one.units.a, 3); };
  assert.ok(Math.abs(chance(1000) - 50) < 8);
  assert.equal(chance(1000), chance(1000));
  assert.deepEqual([chance(1), chance(1e6)], [1, 99]);

  const state = make([asset('a', 1000)], { a: { constellation: 1 } });
  const unit = state.units.a;
  const before = structuredClone(state);
  const line = { target: 3, chance: winChance(game, state, unit, 3), pack: await saferPack(game, state, unit, 3) };
  const plenty = { attack_up: 99, crit_rate_up: 99, crit_mult_up: 99, speed_up: 99 };
  const whole = essenceOffer(game, state, unit, line, plenty);
  assert.deepEqual([whole.uses, whole.isWhole, whole.isChance, whole.from], [line.pack, true, true, line.chance]);
  assert.ok(whole.to >= SAFE_CHANCE);
  const part = essenceOffer(game, state, unit, line, { ...plenty, attack_up: 1 });
  assert.ok(!part.isWhole && part.to >= part.from && part.to < SAFE_CHANCE);
  assert.deepEqual(state, before);
});

test('proposes essences only where they help, and part of a pack only for the nearest angel', async () => {
  const lines = async (record, estimate, count) => {
    const state = make([asset('a', 20)], { a: { constellation: 1 } }, { a: { best: record, equipped: record, attempts: 1 } });
    const found = await essenceLines(game, state, state.units.a, estimate, { attack_up: count, crit_rate_up: count, crit_mult_up: count, speed_up: count });
    return found.map(({ target, chance, offer }) => [target, chance ? 'safer' : 'beat', offer ? (offer.isWhole ? 'whole' : 'part') : '-'].join(' '));
  };
  // The last angel is the fourth here.
  assert.deepEqual(await lines(2, { best: 2 }, 1), ['3 beat part', '4 beat -']);
  assert.deepEqual(await lines(2, { best: 2 }, 999), ['3 beat whole', '4 beat whole']);
  assert.deepEqual(await lines(3, { best: 3 }, 1), ['4 beat part']);
  assert.deepEqual(await lines(3, { best: 4 }, 999), []);
  assert.deepEqual(await lines(2, { best: 3, chance: 60 }, 1), ['3 safer part', '4 beat -']);
  assert.deepEqual(await lines(3, { best: 4, chance: 60 }, 1), ['4 safer part']);
  assert.deepEqual(await lines(3, { best: 4, chance: 95 }, 999), []);
  assert.deepEqual(await lines(2, { best: 3, chance: 95 }, 1), ['4 beat -']);
});

test('raid goal counts real members only and ends when nobody is missing', () => {
  const full = { best: 4, equipped: 4, attempts: 1 };
  const goal = (ids) => raidGoal(game, { satellite: { byUnit: Object.fromEntries(ids.map((id) => [id, full])) } });
  assert.deepEqual(goal(['a', 'b', 'angel']), { members: 2, next: { angel: 2, members: 3 } });
  assert.deepEqual(goal(['a', 'b', 'c', 'd', 'e']), { members: 5, next: null });
});

const row = (name, best, more, estimate) => ({ id: name, name, rare: 1, level: 1, best, tried: best > 0, inRaid: false, ...more, estimate });
const rows = [
  row('Done', 10, { rare: 5, inRaid: true }, { best: 10, share: 1 }),
  row('Near', 9, { rare: 5, level: 3 }, { best: 9, share: 0.6 }),
  row('Rising', 0, { level: 9 }, { best: 9, share: 0.4 }),
  row('Unknown', 2, {}, undefined),
];
const names = (options) => arrange(rows, { filters: new Set(), rarities: new Set(), sort: 'closest', ...options }).map(({ name }) => name);

test('sorts, with finished characters last when looking for the closest to angel 10', () => {
  assert.deepEqual(names({}), ['Near', 'Rising', 'Unknown', 'Done']);
  assert.deepEqual(names({ sort: 'progress' }), ['Rising', 'Done', 'Near', 'Unknown']);
  assert.deepEqual(names({ sort: 'record' }), ['Done', 'Near', 'Unknown', 'Rising']);
  assert.deepEqual(names({ sort: 'level' }), ['Rising', 'Near', 'Done', 'Unknown']);
  assert.deepEqual(names({ sort: 'name' }), ['Done', 'Near', 'Rising', 'Unknown']);
});

test('filters combine, rarities add up, and a missing estimate is not a progress', () => {
  const only = (...filters) => names({ filters: new Set(filters) });
  assert.deepEqual(only('canProgress'), ['Rising']);
  assert.deepEqual(only('neverTried'), ['Rising']);
  assert.deepEqual(only('closeToLast'), ['Near', 'Rising']);
  assert.deepEqual(only('inRaid'), ['Done']);
  assert.deepEqual(only('inRaid', 'canProgress'), []);
  assert.deepEqual(names({ rarities: new Set([5]) }), ['Near', 'Done']);
  assert.deepEqual(names({ rarities: new Set([1, 5]) }).length, 4);
  assert.deepEqual(names({ matches: (name) => name.includes('near') }), ['Near']);
});

async function play(ids, results, stopAfter = Infinity) {
  const fights = [];
  const complete = await runQueue(ids, {
    onTurn: () => {},
    stopped: () => fights.length >= stopAfter,
    fight: async (id) => { fights.push(id); return results[fights.length - 1]; },
  });
  return fights.join('') + (complete ? '.' : '');
}
const plain = { newAngel: false, canProgress: true };
const again = { newAngel: true, canProgress: true };

test('the queue repeats a character only with a new angel and a progress in sight', async () => {
  assert.equal(await play(['a', 'b'], [again, plain, plain]), 'aab.');
  assert.equal(await play(['a', 'b'], [{ newAngel: true, canProgress: false }, plain]), 'ab.');
});

test('the queue starts nothing after Stop or after an interrupted fight', async () => {
  assert.equal(await play(['a', 'b'], [again, plain, plain], 1), 'a');
  assert.equal(await play(['a', 'b'], [plain], 0), '');
  assert.equal(await play(['a', 'b'], [null]), 'a');
});

test('writes short durations', () => {
  assert.deepEqual([23, 60, 3590, 5750].map(duration), ['23 s', '1 min', '1 h 00', '1 h 36']);
});

test('every language has every text', () => {
  const shape = (value) => (value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shape(item)])) : typeof value);
  for (const text of Object.values(TEXTS)) {
    assert.deepEqual(shape(text), shape(TEXTS.en));
    assert.deepEqual(Object.keys(text.filters), Object.keys(FILTERS));
    assert.deepEqual(Object.keys(text.sorts), Object.keys(SORTS));
  }
});

test('connect names the game function that is gone', async () => {
  const all = new Proxy({}, { get: (_, name) => (name === 'then' ? undefined : () => {}) });
  assert.equal(typeof (await connect(String, async () => all)).soloReach, 'function');
  await assert.rejects(connect(String, async (path) => (path === 'systems/satellite-all.js' ? {} : all)), /satellite-all\.js: soloFight is missing/);
});

test('the mod never saves, writes a file or uses the network', () => {
  const folder = new URL('../mod/', import.meta.url);
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.mjs') || name.endsWith('.js'))) {
    const source = readFileSync(new URL(file, folder), 'utf8');
    assert.doesNotMatch(source, /saveGame|startOver|setAside|artMods|XMLHttpRequest|WebSocket|EventSource|sendBeacon|https?:|\brequire\b|node:fs|localStorage\.clear/, file);
  }
});

test('the release check finds game files, copied code and personal data', () => {
  const picture = Buffer.from('a picture of the game');
  const code = `export const somethingFromTheGame = (state, unit) => state.units[unit.id].attack * state.bonus.attack;`;
  const game = { sizes: new Map([[picture.length, []]]), hashes: () => new Set([createHash('sha256').update(picture).digest('hex')]), code: code.replace(/\s+/g, '') };
  const check = (path, content) => inspect([{ path, bytes: Buffer.from(content) }], game);
  assert.deepEqual(check('mod/main.mjs', 'const mine = 1;\n'), []);
  assert.deepEqual(check('docs/images/list.jpg', 'my own screenshot'), []);
  assert.deepEqual(check('docs/images/list.jpg', picture), ['docs/images/list.jpg: is a file of the game']);
  assert.deepEqual(check('mod/face.webp', 'x'), ['mod/face.webp: unexpected kind of file']);
  assert.deepEqual(check('mod/main.mjs', `\n  ${code}`), ['mod/main.mjs:2: same code as in the game']);
  assert.deepEqual(check('notes.md', `id ${'7656119'}${'8000000000'}`), ['notes.md: contains a Steam id']);
  assert.deepEqual(check('notes.md', ['C:', 'Users', 'someone'].join('\\')), ['notes.md: contains a personal folder']);
  assert.deepEqual(check('notes.md', ['someone', 'example.com'].join('@')), ['notes.md: contains an e-mail address']);
  assert.deepEqual(check('data.json', `{"${'save'}Version": 3}`), ['data.json: contains a save']);
});
