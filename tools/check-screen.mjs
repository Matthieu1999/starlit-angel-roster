// Plays the mod's screen in the test bench, with real fights on a copy of a save. Local use only, about a minute.
// Usage: node tools/check-screen.mjs <app.asar> <copy of save.json> [folder for screenshots] [part of a scenario name] [files of another mod]
// The last one is a folder laid out like the game's archive: its files replace the game's, to check both mods together.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { startHarness } from './harness.mjs';

const [archive, savePath, shots, only = '', overlay] = process.argv.slice(2);
const temporary = mkdtempSync(join(tmpdir(), 'angel-roster-check-'));

async function scenario(name, options, play) {
  if (!name.includes(only)) return;
  const game = await startHarness({ archive, savePath, overlay, mod: 'mod', ...options });
  // The game's little characters sometimes pass over a button: wait for the target to be free.
  const click = async (selector) => {
    const [x, y] = await game.until((s) => {
      const node = document.querySelector(s), box = node.getBoundingClientRect(), at = [box.x + box.width / 2, box.y + box.height / 2];
      return node.contains(document.elementFromPoint(...at)) && at;
    }, 20000, selector);
    for (const type of ['mousePressed', 'mouseReleased']) await game.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  const escape = async () => {
    for (const type of ['rawKeyDown', 'keyUp']) await game.cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    await sleep(200);
  };
  const view = () => game.evaluate(() => ({
    list: Boolean(document.querySelector('.ar-screen')?.open), popup: Boolean(document.querySelector('.ar-popup')?.open),
    profile: document.querySelector('#unit-detail-overlay').classList.contains('is-open'), solo: document.querySelector('#satellite-dialog').open,
    message: document.querySelector('.ar-tools .ss-message')?.textContent, scroll: document.querySelector('.ar-list')?.scrollTop, history: history.length, hash: location.hash,
  }));
  const kit = {
    game, click, escape, view,
    // What the game's main process does and says on F10.
    mini: async (on) => {
      await game.cdp('Emulation.setDeviceMetricsOverride', { width: on ? 560 : 1600, height: on ? 420 : 900, deviceScaleFactor: 1, mobile: false });
      await game.evaluate((state) => window.__windowState({ mini: state }), on);
      await sleep(1500);
    },
    nothing: async () => { const now = await view(); assert.deepEqual([now.list, now.popup], [false, false]); },
    shot: async (label) => { if (shots) writeFileSync(join(shots, `${name}-${label}.png`), await game.screenshot()); },
    openList: async () => { await click('#angel-roster-button'); await game.until(() => document.querySelector('.ar-screen')?.open); },
    estimated: () => game.until(() => document.querySelector('.ar-working').textContent === '' && !document.querySelector('.ar-side').textContent.includes('…')),
    popup: () => game.until(() => document.querySelector('.ar-popup')?.open, 40000),
    // Marks the first visible row that should progress and returns its name.
    pickRow: () => game.evaluate(() => {
      document.querySelector('#pick')?.removeAttribute('id');
      const top = document.querySelector('.ar-list').getBoundingClientRect().top;
      const row = [...document.querySelectorAll('.ar-row')].find((node) => node.querySelector('.ss-start') && node.getBoundingClientRect().top > top + 40);
      row.querySelector('.ss-start').id = 'pick';
      row.scrollIntoView({ block: 'nearest' });
      return row.querySelector('strong').textContent;
    }),
  };
  try {
    await game.until(() => window.battleStageReady === true);
    await sleep(1500);
    await play(kit);
    console.log(`ok   ${name}`);
  } catch (error) {
    console.log(`FAIL ${name}: ${error.message}`);
    await kit.shot('fail').catch(() => {});
    process.exitCode = 1;
  } finally {
    await game.stop();
  }
}

// Essences used on each character. Not the stock: normal battles give some at any time.
const essencesUsed = (game) => Object.fromEntries(Object.entries(game.state.save.units).map(([id, unit]) => [id, ESSENCES.map((kind) => unit.permanentItemUses?.[kind] || 0)]));
const BENERIS = 'rare5-rare5_7';
const noErrors = (game) => assert.deepEqual(game.errors, []);
// A copy of the save with some changes.
function saveWith(name, change) {
  const save = JSON.parse(readFileSync(savePath, 'utf8'));
  const path = join(temporary, `${name}.json`);
  writeFileSync(path, JSON.stringify(change(save) || save));
  return path;
}
// A copy of the mod that looks for something the game does not have.
function modWithout(name, selector) {
  const mod = join(temporary, name);
  cpSync('mod', mod, { recursive: true });
  const source = readFileSync('mod/game.mjs', 'utf8');
  assert.ok(source.includes(selector));
  writeFileSync(join(mod, 'game.mjs'), source.replace(selector, `${selector}-gone`));
  return mod;
}
const ESSENCES = ['attack_up', 'crit_rate_up', 'crit_mult_up', 'speed_up'];
const tickRisers = (count) => { for (const box of [...document.querySelectorAll('.ar-row:has(.ss-start) .ar-tick input')].slice(0, count)) box.click(); };

const checks = [
  scenario('fight', {}, async ({ game, click, escape, view, shot, openList, estimated, popup, pickRow }) => {
    await shot('home');
    await openList();
    await estimated();
    await sleep(500);
    await shot('list');
    const listed = await game.evaluate(() => [...document.querySelectorAll('.ar-row')].length);
    assert.equal(listed, Object.values(game.state.save.units).filter((unit) => unit.constellation > 0).length);
    await click('.ar-rare button:last-child');
    await game.evaluate(() => { document.querySelector('.ar-list').scrollTop = 330; });
    await sleep(200);
    const name = await pickRow();
    const before = await view();
    const saved = structuredClone(game.state.save.satellite.byUnit);
    await click('#pick');
    assert.equal((await view()).list, false);
    await popup();
    await sleep(500);
    await shot('popup');
    const changed = Object.entries(game.state.save.satellite.byUnit).filter(([id, entry]) => entry.attempts !== saved[id]?.attempts);
    assert.equal(changed.length, 1);
    await escape();
    const after = await view();
    assert.deepEqual([after.list, after.popup, after.scroll, after.hash], [true, false, before.scroll, '']);
    assert.ok(after.history <= 2);
    const row = await game.evaluate(() => { const node = document.querySelector('.ar-row.is-fought'); return [node.querySelector('strong').textContent, node.querySelector('.ar-score p').firstChild.textContent]; });
    assert.deepEqual(row, [name, String(changed[0][1].best)]);
    await shot('after');

    // The list opened during a fight: no second fight, and the result shows up in it.
    await pickRow();
    await click('#pick');
    await sleep(2500);
    await openList();
    await pickRow();
    await click('#pick');
    assert.match((await view()).message, /special battle/);
    await popup();
    await escape();
    await escape();
    assert.equal((await view()).list, false);
    noErrors(game);
  }),

  scenario('elsewhere', {}, async ({ game, click, view, openList, estimated, pickRow }) => {
    // The game refuses: its own Challenge screen is open.
    await click('#challenge-button');
    await game.until(() => document.querySelector('#challenge-dialog').matches('.is-open, [open]'));
    await game.evaluate(() => document.querySelector('#angel-roster-button').click());
    await game.until(() => document.querySelector('.ar-screen')?.open);
    await estimated();
    await pickRow();
    await game.evaluate(() => document.querySelector('#pick').click());
    await sleep(400);
    const refused = await view();
    assert.deepEqual([refused.list, refused.profile, refused.solo, refused.hash], [true, false, false, '']);
    assert.ok(refused.message);
    await game.evaluate(() => { document.querySelector('.ar-screen .screen-back').click(); document.querySelector('#challenge-dialog .screen-back').click(); });
    await sleep(500);

    // The player opens another screen during the fight: the list must not cover it.
    await openList();
    await pickRow();
    await click('#pick');
    await sleep(1500);
    await game.evaluate((id) => { location.hash = `#/unit/${id}`; }, Object.keys(game.state.save.units).find((id) => game.state.save.units[id].constellation > 0));
    await game.until(() => !document.querySelector('#satellite-result').hidden, 40000);
    await sleep(4000);
    const covered = await view();
    assert.deepEqual([covered.profile, covered.list, covered.popup], [true, false, false]);
    noErrors(game);
  }),

  scenario('own-fight', {}, async ({ game, view }) => {
    // A fight started without the mod's list stays the game's business.
    const id = Object.keys(game.state.save.units).find((unit) => game.state.save.units[unit].constellation > 0 && !game.state.save.satellite.byUnit[unit]);
    await game.evaluate(async (unit) => { const { findPage, startFight } = await import(StarlitMods.asset('angel-roster', 'game.mjs')); return startFight(findPage(), unit); }, id);
    await game.until(() => !document.querySelector('#satellite-result').hidden, 40000);
    await sleep(4000);
    assert.deepEqual([(await view()).list, (await view()).popup], [false, false]);

    // Reading the save fails: short message, button gone, game alive.
    await game.evaluate(() => { gameApi.loadGame = async () => { throw new Error('test'); }; document.querySelector('#angel-roster-button').click(); });
    await game.until(() => document.querySelector('.ar-notice'));
    assert.equal(await game.evaluate(() => document.querySelector('#angel-roster-button')), null);
    assert.deepEqual(game.errors, ['[Angel Roster] turned off: test']);
  }),

  scenario('queue-repeat', {}, async ({ game, click, view, shot, openList, estimated }) => {
    // A character that needs two fights: the player watches them on the main screen, then the list comes back with the result.
    await openList();
    await estimated();
    // The one whose first fight should fall the shortest, so that luck does not make the second one useless.
    const name = await game.evaluate(async () => {
      const mod = (file) => import(StarlitMods.asset('angel-roster', file));
      const [{ baseStats, buildState, connect, loadNames }, { forecast }] = await Promise.all([mod('game.mjs'), mod('roster.mjs')]);
      const functions = await connect(StarlitMods.game);
      const state = buildState(functions, await gameApi.loadGame(), await gameApi.listAssets());
      const nameOf = await loadNames(functions, StarlitMods.game, state.language);
      const { angels } = functions.satelliteDefinition();
      const [{ id }] = Object.values(state.units).filter((unit) => unit.constellation > 0)
        .map((unit) => ({ id: unit.id, ...forecast(functions, state, unit), first: functions.soloReach(state, unit, baseStats(functions, unit)) }))
        .filter(({ wins }) => wins === 2).sort((a, b) => a.first / angels[a.best - 1].total - b.first / angels[b.best - 1].total);
      const row = [...document.querySelectorAll('.ar-row')].find((node) => node.querySelector('strong').textContent === nameOf(id));
      row.querySelector('.ar-tick input').click();
      return nameOf(id);
    });
    const saved = structuredClone(game.state.save.satellite.byUnit);
    await click('.ar-queue .ss-start');
    const from = Date.now();
    await sleep(3000);
    await shot('running');
    assert.deepEqual([(await view()).list, await game.evaluate(() => document.querySelector('#angel-roster-button').textContent)], [false, 'Angels 1 / 1']);
    await game.until(() => document.querySelector('.ar-screen').matches('.has-all-result'), 60000);
    console.log(`     queue: ${((Date.now() - from) / 2000).toFixed(1)} s per fight`);
    await sleep(700);
    await shot('summary');
    const changed = Object.entries(game.state.save.satellite.byUnit).filter(([id, entry]) => entry.attempts !== saved[id]?.attempts);
    assert.deepEqual(changed.map(([id, entry]) => entry.attempts - (saved[id]?.attempts || 0)), [2]);
    const tile = await game.evaluate(() => [document.querySelector('.ar-screen .ssa-title').textContent, [...document.querySelectorAll('.ssa-figures b')].map((node) => node.textContent).join(' '), document.querySelectorAll('.ssa-tile').length, document.querySelector('.ssa-tile strong').textContent, document.querySelector('.ssa-gain b').textContent, document.querySelector('#challenge-button').disabled, document.querySelector('#angel-roster-button').textContent]);
    assert.deepEqual(tile, ['Queue finished', '2 1 6', 1, name, String(changed[0][1].best), false, 'Angels']);
    noErrors(game);
  }),

  scenario('queue-wait', {}, async ({ game, click, view, openList, estimated }) => {
    // Another screen of the game is open: the queue waits for it to close.
    await openList();
    await estimated();
    await game.evaluate(() => { for (const box of [...document.querySelectorAll('.ar-row:has(.ss-start) .ar-tick input')].slice(0, 2)) box.click(); });
    await click('.ar-queue .ss-start');
    await sleep(500);
    assert.equal((await view()).list, false);
    await game.evaluate((id) => { location.hash = `#/unit/${id}`; }, Object.keys(game.state.save.units).find((id) => game.state.save.units[id].constellation > 0));
    await game.until(() => !document.querySelector('#satellite-result').hidden, 40000);
    await sleep(4000);
    assert.deepEqual([(await view()).profile, (await view()).list], [true, false]);
    assert.equal(await game.evaluate(() => document.querySelector('#satellite-result').hidden), false);
    await game.evaluate(() => document.querySelector('#unit-detail-close').click());
    await game.until(() => document.querySelector('#angel-roster-button').textContent === 'Angels 2 / 2' && document.querySelector('#satellite-result').hidden && document.querySelector('#challenge-button').disabled, 5000);

    // The player gives up the second fight with the game's button: the queue ends and shows the first result.
    const saved = structuredClone(game.state.save.satellite.byUnit);
    await sleep(2500);
    await click('#battle-skip');
    await game.until(() => document.querySelector('.has-all-result'), 5000);
    assert.deepEqual(await game.evaluate(() => [document.querySelector('.ar-screen .ssa-title').textContent, document.querySelector('.ssa-figures b').textContent, document.querySelectorAll('.ssa-tile').length]), ['Queue stopped', '1', 1]);
    assert.deepEqual(game.state.save.satellite.byUnit, saved);
    assert.equal(await game.evaluate(() => document.querySelector('#angel-roster-button').textContent), 'Angels');

    // Given up during the very first fight: nothing to show, the player stays in the game.
    await click('.ar-screen .screen-back');
    await click('.ar-queue .ss-start');
    await sleep(2500);
    await click('#battle-skip');
    await sleep(2500);
    assert.equal((await view()).list, false);
    noErrors(game);
  }),

  scenario('queue-covered', {}, async ({ game, click, view, openList, estimated }) => {
    // The queue ends behind another screen: its result comes as soon as that screen is closed.
    await openList();
    await estimated();
    await game.evaluate(() => document.querySelector('.ar-row:has(.ss-start) .ar-tick input').click());
    await click('.ar-queue .ss-start');
    await sleep(500);
    await game.evaluate((id) => { location.hash = `#/unit/${id}`; }, Object.keys(game.state.save.units).find((id) => game.state.save.units[id].constellation > 0));
    await game.until(() => document.querySelector('#angel-roster-button').textContent === 'Angels', 40000);
    await sleep(2000);
    assert.deepEqual([(await view()).profile, (await view()).list], [true, false]);
    await game.evaluate(() => document.querySelector('#unit-detail-close').click());
    await game.until(() => document.querySelector('.ar-screen').matches('.has-all-result[open]'), 3000);
    noErrors(game);
  }),

  scenario('queue-stop', {}, async ({ game, click, escape, view, shot, openList, estimated }) => {
    await openList();
    await estimated();
    // Essences needed, for a character who still has two angels to beat.
    await game.evaluate(() => { [...document.querySelectorAll('.ar-row')].find((node) => node.querySelector('.ar-score p').textContent === '8/ 10').querySelector('.ar-flask').id = 'flask'; });
    await click('#flask');
    const packs = await game.until(() => { const all = [...document.querySelectorAll('.ar-pack')].map((node) => [...node.querySelectorAll('b')].map((count) => Number(count.textContent.replace(/\D/g, '')))); return all.length && all; });
    assert.equal(packs.length, 3);
    assert.ok(packs[0][0] > 0 && packs[0][0] < packs[1][0] && packs[1][3] < packs[1][0]);
    assert.deepEqual(packs[2], ['attack_up', 'crit_rate_up', 'crit_mult_up', 'speed_up'].map((id) => game.state.save.itemInventory[id]));
    await sleep(200);
    await shot('cost');
    assert.ok(await game.evaluate(() => document.querySelector('.ar-cost').getBoundingClientRect().bottom <= document.querySelector('.ar-list').getBoundingClientRect().bottom + 1));

    // Stop during the first of all the fights: it ends normally, nothing follows, and a fight without a new record is in the result.
    await click('.ar-rare button:last-child');
    await game.evaluate(() => [...document.querySelectorAll('.ar-row')].find((node) => /No progress/.test(node.textContent)).querySelector('.ar-tick input').click());
    await game.evaluate(() => { for (const box of [...document.querySelectorAll('.ar-row:has(.ss-start) .ar-tick input')].slice(0, 3)) box.click(); });
    const ticked = await game.evaluate(() => document.querySelectorAll('.ar-tick input:checked').length);
    assert.ok(ticked > 2);
    await shot('ticked');
    const saved = structuredClone(game.state.save.satellite.byUnit);
    await click('.ar-queue .ss-start');
    await sleep(2000);
    await openList();
    await shot('open-during');
    await game.evaluate(() => { document.querySelector('.ar-row:not(.is-fighting) [data-part=fight]').click(); });
    assert.match((await view()).message, /queue is running/);
    await click('.ar-queue button:last-child');
    await sleep(300);
    assert.match(await game.evaluate(() => document.querySelector('.ar-queue > span').textContent), /^Stopping after/);
    assert.equal(await game.evaluate(() => document.querySelector('#challenge-button').disabled), true);
    await game.until(() => document.querySelector('.has-all-result'), 40000);
    await sleep(3000);
    await shot('summary');
    assert.deepEqual(await game.evaluate(() => [document.querySelector('.ar-screen .ssa-title').textContent, [...document.querySelectorAll('.ssa-figures b')].map((node) => node.textContent).join(' ')]), ['Queue stopped', '1 0 6']);
    const changed = Object.entries(game.state.save.satellite.byUnit).filter(([id, entry]) => entry.attempts !== saved[id]?.attempts);
    assert.equal(changed.length, 1);
    assert.equal(await game.evaluate(() => document.querySelector('#challenge-button').disabled), false);
    assert.equal(await game.evaluate(() => document.querySelectorAll('.ar-tick input:checked').length), ticked - 1);
    await escape();
    assert.deepEqual([(await view()).list, await game.evaluate(() => document.querySelector('.has-all-result'))], [true, null]);
    noErrors(game);
  }),

  scenario('raid-team', {}, async ({ game, click, escape, view, shot, openList, estimated }) => {
    // The raid window over the list, with the favorite; the formation editor works there; Escape goes back step by step.
    const shown = () => game.evaluate(() => { const dialog = document.querySelector('#satellite-dialog'); return [dialog.open, dialog.dataset.mode, document.querySelector('.ss-who span').textContent]; });
    await openList();
    await estimated();
    await shot('button');
    await click('.ar-goal');
    await game.until(() => document.querySelector('#satellite-dialog').open);
    const [, mode, who] = await shown();
    assert.equal(mode, 'raid');
    assert.match(who, /^Kanade/);
    await shot('window');
    await click('#satellite-dialog .ss-edit');
    await game.until(() => document.querySelector('#raid-formation-board')?.open);
    await escape();
    assert.deepEqual([(await shown())[0], (await view()).list], [true, true]);
    await escape();
    await sleep(600);
    let now = await view();
    assert.deepEqual([now.solo, now.profile, now.list, now.hash], [false, false, true, '']);
    await estimated();

    // A raid started there: the list leaves the way, and the game keeps its own result.
    await click('.ar-goal');
    await game.until(() => document.querySelector('#satellite-dialog').open);
    const { attempts } = game.state.save.satellite.raid;
    await click('#satellite-dialog .ss-start');
    await sleep(500);
    now = await view();
    assert.deepEqual([now.solo, now.profile, now.list], [false, false, false]);
    // Opened again during the raid: a message instead of a window that could cut it short.
    await openList();
    if (await game.evaluate(() => document.querySelector('#challenge-button').disabled)) {
      await click('.ar-goal');
      assert.match((await view()).message, /special battle/);
      assert.equal((await view()).solo, false);
    }
    await click('.ar-screen .screen-back');
    await game.until(() => !document.querySelector('#satellite-result').hidden, 40000);
    await sleep(2500);
    now = await view();
    assert.deepEqual([now.list, now.popup, game.state.save.satellite.raid.attempts], [false, false, attempts + 1]);
    await game.until(() => document.querySelector('#satellite-result').hidden, 20000);

    // Not during a queue.
    await openList();
    await estimated();
    await game.evaluate(tickRisers, 1);
    await game.evaluate(() => document.querySelector('.ar-queue .ss-start').click());
    await sleep(1500);
    await openList();
    await shot('queue');
    assert.equal(await game.evaluate(() => document.querySelector('.ar-goal').disabled), true);
    noErrors(game);
  }),

  scenario('raid-solo-favorite', { savePath: saveWith('solo-favorite', (save) => { save.favoriteUnitId = BENERIS; }) }, async ({ game, click, view, openList, estimated }) => {
    // A favorite outside the raid team: the game opens the solo side, the mod goes to the raid. An angel equipped there shows in the list.
    await openList();
    await estimated();
    await click('.ar-goal');
    await game.until(() => document.querySelector('#satellite-dialog').open);
    assert.equal(await game.evaluate(() => document.querySelector('#satellite-dialog').dataset.mode), 'raid');
    await game.evaluate(() => { const dialog = document.querySelector('#satellite-dialog'); dialog.querySelector('.ss-tab').click(); dialog.querySelectorAll('.ss-stop')[7].click(); dialog.querySelector('.ss-wear').click(); dialog.querySelector('.screen-back').click(); });
    await sleep(1500);
    await estimated();
    assert.match(await game.evaluate(() => document.querySelector('.ar-screen').open && [...document.querySelectorAll('.ar-row')].find((node) => node.querySelector('strong').textContent === 'Beneris').querySelector('.ar-worn').textContent), /Sagittella\+40%/);
    assert.equal((await view()).profile, false);
    noErrors(game);
  }),

  scenario('raid-none', { savePath: saveWith('no-raid', (save) => { for (const entry of Object.values(save.satellite.byUnit)) entry.best = Math.min(entry.best, 9); save.satellite.raid = undefined; }) }, async ({ game, openList, estimated }) => {
    await openList();
    await estimated();
    assert.equal(await game.evaluate(() => { const goal = document.querySelector('.ar-goal'); goal.click(); return goal.disabled && !document.querySelector('#satellite-dialog').open; }), true);
    noErrors(game);
  }),

  scenario('essence-part', {}, async ({ game, click, escape, view, shot, openList, estimated }) => {
    // Not enough for the next angel: the stock can be added, after a question, to this character only.
    const person = async (name) => {
      await game.evaluate((wanted) => [...document.querySelectorAll('.ar-row')].find((node) => node.querySelector('strong').textContent === wanted).querySelector('.ar-flask').click(), name);
      await game.until((wanted) => document.querySelector('[data-part^=add-]')?.closest('.ar-row').querySelector('strong').textContent === wanted, 5000, name);
    };
    const question = () => game.evaluate(() => document.querySelector('.ar-ask')?.innerText.replace(/\s+/g, ' ') || '');
    await openList();
    await estimated();
    const before = essencesUsed(game);
    await person('Beneris');
    await shot('offer');
    assert.equal(await game.evaluate(() => document.querySelector('[data-part^=add-]').textContent), 'Add what you have');
    // Cancel, Escape and closing the panel all leave everything as it was.
    await click('[data-part^=add-]');
    assert.match(await question(), /Use these essences on Beneris\? .*permanent/);
    assert.equal(await game.evaluate(() => document.activeElement.dataset.part), 'use-no');
    await shot('question');
    await click('[data-part=use-no]');
    assert.equal(await question(), '');
    await click('[data-part^=add-]');
    await escape();
    assert.deepEqual([await question(), (await view()).list], ['', true]);
    await click('[data-part^=add-]');
    await person('Ecoria');
    assert.equal(await question(), '');
    assert.deepEqual(essencesUsed(game), before);

    // Confirmed, with a second click right behind: used once, all of the stock the next angel asks for, by the game.
    await person('Beneris');
    await click('[data-part^=add-]');
    const asked = await game.evaluate(() => [...document.querySelectorAll('.ar-ask b')].map((node) => Number(node.textContent)));
    const stock = ESSENCES.map((kind) => game.state.save.itemInventory[kind]);
    assert.ok(asked.length === 4 && asked.every((count, index) => count <= stock[index]));
    await game.evaluate(() => { const yes = document.querySelector('[data-part=use-yes]'); yes.click(); yes.click(); document.querySelector('.ar-queue .ss-button:not([hidden])').click(); });
    await game.until(() => /^Essences added/.test(document.querySelector('.ar-tools .ss-message').textContent), 15000);
    await sleep(500);
    await shot('after');
    assert.deepEqual(essencesUsed(game), { ...before, [BENERIS]: before[BENERIS].map((count, index) => count + asked[index]) });
    const now = await view();
    assert.deepEqual([now.list, now.profile, now.solo, now.hash, await game.evaluate(() => document.querySelector('#unit-items-dialog').open)], [true, false, false, '', false]);
    // The list still works: a fight starts at once.
    await click('.ar-row [data-part=fight]');
    await game.until(() => document.querySelector('#challenge-button').disabled, 5000);
    noErrors(game);
  }),

  scenario('essence-whole', { savePath: saveWith('rich', (save) => { for (const id of ESSENCES) save.itemInventory[id] = 400; }) }, async ({ game, click, escape, view, shot, openList, estimated, popup }) => {
    // Enough for the last angel: exactly the amounts shown, then the character can go for it.
    await openList();
    await estimated();
    await click('.ar-row .ar-flask');
    await game.until(() => document.querySelector('[data-part^=add-]'));
    const [label, pack] = await game.evaluate(() => { const line = document.querySelector('[data-part^=add-]').parentElement; return [line.innerText.replace(/\s+/g, ' '), [...line.querySelectorAll('b')].map((node) => Number(node.textContent))]; });
    assert.match(label, /Should beat angel 10 \(est\.\) Add essences/);
    await shot('offer');
    await click('[data-part^=add-]');
    const saves = game.state.saves;
    const before = essencesUsed(game);
    await game.evaluate(() => { window.__frames = []; let last = performance.now(); (function step() { const now = performance.now(); __frames.push(now - last); last = now; requestAnimationFrame(step); })(); });
    // The question stays and ticks what the game has used; nothing in the row can be pressed, Escape does nothing.
    await game.evaluate(() => {
      window.__ticks = [];
      const look = () => {
        const box = document.querySelector('.ar-ask');
        if (!box) return;
        const row = box.closest('.ar-row');
        __ticks.push([box.querySelectorAll('.is-used').length, box.textContent.includes('Adding the essences…'), [...row.querySelectorAll('button')].every((node) => node.disabled)]);
      };
      new MutationObserver(look).observe(document.querySelector('.ar-list'), { childList: true, subtree: true });
    });
    await click('[data-part=use-yes]');
    await shot('adding');
    await escape();
    await game.until(() => /^Essences added/.test(document.querySelector('.ar-tools .ss-message').textContent), 15000);
    const ticks = await game.evaluate(() => __ticks);
    assert.deepEqual([...new Set(ticks.map(([count]) => count))], [0, 1, 2, 3, 4]);
    assert.ok(ticks.every(([, says, isOff]) => says && isOff));
    assert.equal((await view()).list, true);
    console.log(`     essences: longest stop ${Math.max(...await game.evaluate(() => __frames)).toFixed(0)} ms, ${game.state.saves - saves} saves by the game`);
    await shot('after');
    assert.deepEqual(essencesUsed(game), { ...before, [BENERIS]: before[BENERIS].map((count, index) => count + pack[index]) });
    assert.ok(ESSENCES.every((id, index) => game.state.save.itemInventory[id] >= 400 - pack[index] && game.state.save.itemInventory[id] < 400));
    // Expected to beat the last angel: nothing more to add, and no angel 11.
    await game.until(() => document.querySelector('.ar-cost > p'));
    await shot('enough');
    assert.match(await game.evaluate(() => document.querySelector('.ar-cost').innerText.replace(/\s+/g, ' ')), /^Should already beat angel 10 \(est\.\), no essences needed\. You have [\d ]+$/);
    assert.equal(await game.evaluate(() => Boolean(document.querySelector('.ar-row .ss-start[data-part=fight]:not(:disabled)'))), true);
    await click('.ar-row [data-part=fight]');
    await popup();
    noErrors(game);
  }),

  scenario('essence-missed', { savePath: saveWith('missed', (save) => { save.language = 'fr'; for (const id of ESSENCES) save.itemInventory[id] = 900; }) }, async ({ game, escape, shot, openList, estimated, popup }) => {
    // A fight lost against the estimate: the chance to win and the essences for a safer one, then plain bad luck. In French, in the smallest window.
    const inRow = (read, ...more) => game.evaluate(`() => { const row = [...document.querySelectorAll('.ar-row')].find((node) => node.querySelector('strong').textContent === 'Aurorea'); return (${read})(row, ...${JSON.stringify(more)}); }`);
    const words = () => inRow((row) => [row.querySelector('.ar-score > small').textContent, row.querySelector('.ar-cost')?.innerText.replace(/\s+/g, ' ') || '']);
    const press = (part) => inRow((row, name) => row.querySelector(`[data-part^=${name}]`).click(), part);
    const settled = async () => { await estimated(); await game.until(() => document.querySelector('.ar-pack') && !document.querySelector('.ar-ask')); };
    const add = async () => { await press('add-'); await press('use-yes'); await game.until(() => /^Essences ajoutées/.test(document.querySelector('.ar-tools .ss-message').textContent), 15000); await settled(); };
    // No critical hit in the real fight; the mod's simulations have their own luck.
    const unlucky = (on) => game.evaluate((isOn) => { window.__random ||= Math.random; Math.random = isOn ? () => 0.999 : window.__random; }, on);
    await game.cdp('Emulation.setDeviceMetricsOverride', { width: 1024, height: 576, deviceScaleFactor: 1, mobile: false });
    await openList();
    await estimated();
    await press('cost');
    await settled();
    await add();
    assert.match((await words())[1], /^Devrait déjà battre l’ange 10 \(est\.\), aucune essence nécessaire\. Vous avez/);

    await unlucky(true);
    await press('fight');
    await popup();
    await unlucky(false);
    await game.evaluate(() => document.querySelector('.ar-popup .ss-start').click());
    await settled();
    await shot('missed');
    const [detail, panel] = await words();
    const [, chance] = detail.match(/^Raté · env\. (\d+)% de chance$/);
    const [, from, to] = panel.match(/^Pour battre l’ange 10 plus sûrement [+\d\s]+Chance par combat : (\d+)% → (\d+)% \(est\.\) Ajouter Vous avez/);
    assert.ok(from === chance && Number(chance) < 90 && Number(to) >= 90);
    const cut = await game.evaluate(() => [...document.querySelectorAll('.ar-row :is(button, small, .ar-pack span, .ar-cost)')].filter((node) => node.scrollWidth > node.clientWidth + 1 && node.clientWidth).map((node) => node.textContent));
    assert.deepEqual(cut, []);
    console.log(`     missed fight: ${chance}%, then ${to}% with ${panel.match(/sûrement ([+\d ]+?) Chance/)[1]}`);

    // Added: the missed fight no longer counts. Lost again, this time in the queue: no more essences asked for.
    await add();
    assert.match((await words())[0], /^1 combat$/);
    assert.match((await words())[1], /^Devrait déjà battre l’ange 10/);
    await inRow((row) => row.querySelector('.ar-tick input').click());
    await unlucky(true);
    await game.evaluate(() => document.querySelector('.ar-queue .ss-start').click());
    await game.until(() => document.querySelector('.ar-screen').open && document.querySelector('.has-all-result'), 45000);
    await unlucky(false);
    await escape(); // Closes the queue's result.
    await settled();
    await shot('unlucky');
    assert.match((await words())[1], new RegExp(`^C’était de la malchance, réessayez : env\\. ${to}% de chance par combat\\. Vous avez [\\d ]+$`));
    noErrors(game);
  }),

  scenario('essence-early', {}, async ({ game, click, view, openList, estimated, popup }) => {
    // During a fight and before the estimates are there: the fight, the essences and the new estimate all count.
    await openList();
    await game.evaluate(() => { const fight = document.querySelectorAll('.ar-row')[3].querySelector('[data-part=fight]'); fight.click(); });
    await sleep(3000);
    await game.evaluate((ms) => { const plain = window.setTimeout; window.setTimeout = (work, wait, ...more) => plain(work, wait || ms, ...more); }, 25); // Slow estimates.
    await openList();
    const name = 'Beneris';
    await game.evaluate((wanted) => [...document.querySelectorAll('.ar-row')].find((node) => node.querySelector('strong').textContent === wanted).querySelector('.ar-flask').click(), name);
    await game.until(() => document.querySelector('[data-part^=add-]'));
    assert.notEqual(await game.evaluate(() => document.querySelector('.ar-working').textContent), '');
    const before = essencesUsed(game)[BENERIS];
    await click('[data-part^=add-]');
    await click('[data-part=use-yes]');
    await game.until(() => /^Essences added/.test(document.querySelector('.ar-tools .ss-message').textContent), 15000);
    assert.ok(essencesUsed(game)[BENERIS].every((count, index) => count > before[index]));
    assert.equal(await game.evaluate(() => document.querySelector('#challenge-button').disabled), true);
    await popup();
    await estimated();
    const shown = await game.evaluate((wanted) => [...document.querySelectorAll('.ar-row')].find((node) => node.querySelector('strong').textContent === wanted).querySelector('.ar-track small').textContent, name);
    assert.match(shown, /82%/);
    assert.equal((await view()).profile, false);
    noErrors(game);
  }),

  scenario('essence-guard', {}, async ({ game, openList, estimated }) => {
    // The game's "Use items" screen keeps the previous character when a page does not open. Nothing may be used then.
    const before = essencesUsed(game);
    const use = (id, name) => game.evaluate(async (unit, shown) => {
      const { findPage, useEssences } = await import(StarlitMods.asset('angel-roster', 'game.mjs'));
      const page = findPage();
      await useEssences(page, unit, shown, { attack_up: 1, crit_rate_up: 1, crit_mult_up: 1, speed_up: 1 }, () => new Promise((done) => setTimeout(done, 50)));
      await new Promise((done) => setTimeout(done, 500));
      return [page.profile.classList.contains('is-open'), page.items.open, location.hash];
    }, id, name);
    const full = await game.evaluate(async () => {
      const { connect, loadNames } = await import(StarlitMods.asset('angel-roster', 'game.mjs'));
      return (await loadNames(await connect(StarlitMods.game), StarlitMods.game, 'en')).full('rare5-rare5_7');
    });
    for (const [id, name] of [[BENERIS, 'Somebody else'], ['nobody', full], ['nobody', 'Somebody else']]) assert.deepEqual(await use(id, name), [false, false, '']);
    // More than the stock: the game refuses it, nothing is ticked and the next kind is not tried.
    const ticked = await game.evaluate(async (unit, shown) => { const { findPage, useEssences } = await import(StarlitMods.asset('angel-roster', 'game.mjs')); const seen = []; await useEssences(findPage(), unit, shown, { attack_up: 99999, crit_rate_up: 1 }, async (kind) => { seen.push(kind); }); return seen; }, BENERIS, full);
    await sleep(500);
    assert.deepEqual(ticked, []);
    assert.deepEqual(essencesUsed(game), before);
    // With the queue running, nothing can be added.
    await openList();
    await estimated();
    await game.evaluate(tickRisers, 1);
    await game.evaluate(() => document.querySelector('.ar-queue .ss-start').click());
    await sleep(1500);
    await openList();
    await game.evaluate(() => document.querySelector('.ar-row .ar-flask').click());
    await game.until(() => document.querySelector('[data-part^=add-]'));
    assert.equal(await game.evaluate(() => { const add = document.querySelector('[data-part^=add-]'); add.click(); return add.disabled && !document.querySelector('.ar-ask'); }), true);
    assert.deepEqual(essencesUsed(game), before);
    noErrors(game);
  }),

  scenario('missing-element', { mod: modWithout('missing-start', '#satellite-result h2') }, async ({ game }) => {
    await sleep(1500);
    assert.equal(await game.evaluate(() => document.querySelector('#angel-roster-button, .ar-screen, .ar-popup')), null);
    assert.deepEqual(game.errors, ['[Angel Roster] turned off: #satellite-result h2-gone is missing']);
  }),

  scenario('missing-card', { mod: modWithout('missing-card', '#unit-items-dialog .challenge-item-name') }, async ({ game }) => {
    await sleep(1500);
    assert.equal(await game.evaluate(() => document.querySelector('#angel-roster-button, .ar-screen, .ar-popup')), null);
    assert.deepEqual(game.errors, ['[Angel Roster] turned off: #unit-items-dialog .challenge-item-name-gone is missing']);
  }),

  scenario('missing-later', { mod: modWithout('missing-later', '.unit-detail-gear-socket.is-angel') }, async ({ game, click, view, shot, openList, estimated, pickRow }) => {
    // Something is gone only when a fight starts: short message, no button left, no page of the game left open.
    await openList();
    await estimated();
    await pickRow();
    await click('#pick');
    await game.until(() => document.querySelector('.ar-notice'));
    await shot('notice');
    const after = await view();
    assert.deepEqual([after.list, after.profile, after.solo, after.hash], [false, false, false, '']);
    assert.equal(await game.evaluate(() => document.querySelector('#angel-roster-button')), null);
    assert.deepEqual(game.errors, ['[Angel Roster] turned off: .unit-detail-gear-socket.is-angel-gone is missing']);
  }),

  scenario('mini-window', {}, async ({ game, click, mini, nothing, openList, estimated, popup, pickRow }) => {
    // Entered with the list open, then with a result open: the game closes both, as its own screens.
    await openList();
    await estimated();
    await mini(true);
    await nothing();
    await mini(false);
    await openList();
    await pickRow();
    await click('#pick');
    await popup();
    await mini(true);
    await nothing();
    await mini(false);

    // A single fight that ends in the small window leaves it alone.
    await openList();
    await estimated();
    await pickRow();
    await click('#pick');
    await sleep(1000);
    await mini(true);
    await game.until(() => !document.querySelector('#satellite-result').hidden, 40000);
    await sleep(4000);
    await nothing();
    noErrors(game);
  }),

  scenario('mini-queue', {}, async ({ game, click, mini, nothing, shot, openList, estimated }) => {
    // The queue goes on in the small window, and its result waits for the normal one.
    await openList();
    await estimated();
    await game.evaluate(tickRisers, 2);
    await click('.ar-queue .ss-start');
    await sleep(1000);
    await mini(true);
    await shot('queue');
    await game.until(() => document.querySelector('#angel-roster-button').textContent === 'Angels', 120000);
    await sleep(2000);
    await nothing();
    await mini(false);
    await game.until(() => document.querySelector('.ar-screen').matches('.has-all-result[open]'), 3000);
    noErrors(game);
  }),

  scenario('fever', { savePath: saveWith('fever', (save) => { Object.assign(save.fever, { charge: 1800, battles: 0 }); }) }, async ({ game, click, view, shot, openList, estimated }) => {
    // Fights during FEVER pause it: not one of its battles is lost.
    await game.evaluate(() => (document.querySelector('.fever-gauge-push') || document.querySelector('#fever-ready-chip')).click());
    for (const end = Date.now() + 90000; !(game.state.save.fever.battles > 0) && Date.now() < end;) await sleep(300);
    assert.ok(game.state.save.fever.battles > 0);
    await sleep(3000);
    await shot('before');
    await openList();
    await estimated();
    await game.evaluate(tickRisers, 2);
    await shot('list');
    await click('.ar-queue .ss-start');
    await sleep(1500);
    const before = game.state.save.fever.battles;
    await shot('fight');
    await game.until(() => document.querySelector('.has-all-result'), 120000);
    console.log(`     FEVER battles left: ${before} at the first fight, ${game.state.save.fever.battles} after the queue`);
    assert.equal(game.state.save.fever.battles, before);
    assert.equal((await view()).list, true);
    noErrors(game);
  }),

  scenario('demon-gate', { savePath: saveWith('gate', (save) => { save.demonGate.waited = 1e9; }) }, async ({ game, click, view, shot, openList, estimated, pickRow }) => {
    // A Demon Gate is certain at the next battle. It waits for nobody: neither Fight nor the queue may throw it away.
    const { met, left, broken } = structuredClone(game.state.save.demonGate);
    const inGate = () => game.until(() => document.querySelector('#challenge-button').disabled && document.querySelector('#satellite-result').hidden, 90000);
    await inGate();
    await sleep(4000);
    await shot('battle');
    await openList();
    await estimated();
    await pickRow();
    await click('#pick');
    assert.match((await view()).message, /special battle/);
    const saved = structuredClone(game.state.save.satellite.byUnit);
    await game.evaluate(tickRisers, 1);
    await click('.ar-queue .ss-start');
    await game.until(() => document.querySelector('.has-all-result'), 150000);
    const gate = game.state.save.demonGate;
    console.log(`     Gate: met ${met} -> ${gate.met}, left ${left.toFixed(3)} -> ${gate.left.toFixed(3)}, broken ${broken.length} -> ${gate.broken.length}`);
    assert.equal(gate.met, met + 1);
    assert.ok(gate.left < left || gate.broken.length > broken.length);
    assert.equal(Object.entries(game.state.save.satellite.byUnit).filter(([id, entry]) => entry.attempts !== saved[id]?.attempts).length, 1);
    noErrors(game);
  }),

  scenario('gate-call', { savePath: saveWith('call', (save) => { save.demonGate.waited = 1e9; }) }, async ({ game, click, view, shot, openList, estimated, pickRow }) => {
    // With the list open the game announces the Gate for 10 seconds. A fight started then only delays it.
    const { met } = game.state.save.demonGate;
    await openList();
    await estimated();
    await game.until(() => [...document.querySelectorAll('[class*="dg-call"], [class*="gate-call"], [popover]:popover-open')].some((node) => node.checkVisibility()), 60000);
    await sleep(1500);
    await shot('call');
    await pickRow();
    await click('#pick');
    await sleep(3000);
    await shot('fight');
    assert.equal(game.state.save.demonGate.met, met);
    await game.until(() => document.querySelector('.ar-popup')?.open, 40000);
    // Nobody touches anything: the Gate comes back, and the game closes the list by itself.
    for (const end = Date.now() + 90000; game.state.save.demonGate.met === met && Date.now() < end;) await sleep(300);
    await sleep(3000);
    await shot('gate');
    assert.deepEqual([game.state.save.demonGate.met, (await view()).list, (await view()).popup], [met + 1, false, false]);
    noErrors(game);
  }),

  scenario('recruit', { savePath: saveWith('recruit', (save) => { save.units['rare5-rare5_104'].mana = 1e6; }) }, async ({ game, click, view, shot, openList, estimated, popup, pickRow }) => {
    // Someone joins during the fight: the list that comes back has them, once.
    const rows = () => game.evaluate(() => { const names = [...document.querySelectorAll('.ar-row strong')].map((node) => node.textContent); return [names.length, new Set(names).size]; });
    await openList();
    await estimated();
    const [before] = await rows();
    await pickRow();
    await click('#pick');
    await sleep(2500);
    await game.evaluate(() => document.querySelector('#recruit-ready-chip').click());
    await sleep(1500);
    await shot('card');
    await game.evaluate(() => { const card = document.querySelector('[data-unit-id="rare5-rare5_104"]'); card.click(); });
    for (const end = Date.now() + 5000; !(game.state.save.units['rare5-rare5_104'].constellation > 0) && Date.now() < end;) await sleep(200);
    assert.equal(game.state.save.units['rare5-rare5_104'].constellation > 0, true);
    await popup();
    await sleep(500);
    await shot('after');
    assert.deepEqual(await rows(), [before + 1, before + 1]);
    assert.equal((await view()).list, true);
    noErrors(game);
  }),

  scenario('new-game', { savePath: saveWith('new', () => ({})) }, async ({ game, shot }) => {
    // No save yet: the list opens without an error, empty or with the first characters.
    await game.evaluate(() => document.querySelector('#angel-roster-button').click());
    await game.until(() => document.querySelector('.ar-screen')?.open && document.querySelector('.ar-working').textContent === '');
    await sleep(500);
    await shot('list');
    const listed = await game.evaluate(() => document.querySelectorAll('.ar-row').length);
    assert.equal(listed, Object.values(game.state.save.units || {}).filter((unit) => unit.constellation > 0).length);
    noErrors(game);
  }),

  scenario('keyboard', {}, async ({ game, view, escape, estimated }) => {
    const press = async (key, code, text) => {
      await game.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text, windowsVirtualKeyCode: { Tab: 9, Enter: 13, ' ': 32 }[key] });
      await game.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
      await sleep(60);
    };
    const focus = () => game.evaluate(() => { const node = document.activeElement; return node.dataset.part || node.className || node.id; });
    // The page takes no focus until the startup screen is gone.
    await game.until(() => { const button = document.querySelector('#angel-roster-button'); button.focus(); return document.activeElement === button; });
    await press('Enter', 'Enter', '\r');
    await game.until(() => document.querySelector('.ar-screen')?.open);
    await estimated();
    // Tab goes through the whole header and tools, then row by row, and never leaves the list.
    const path = [];
    for (let left = 40; left && path.filter((part) => part === 'fight').length < 2; left -= 1) {
      await press('Tab', 'Tab');
      path.push(await focus());
    }
    assert.deepEqual(path.slice(-6), ['tick', 'cost', 'fight', 'tick', 'cost', 'fight']);
    assert.ok(await game.evaluate(() => document.querySelector('.ar-screen').contains(document.activeElement)));
    await game.evaluate(() => document.querySelector('.ar-row:has(.ss-start) .ar-tick input').focus());
    await press(' ', 'Space', ' ');
    assert.deepEqual([await focus(), await game.evaluate(() => document.querySelectorAll('.ar-tick input:checked').length)], ['tick', 1]);
    await press('Tab', 'Tab');
    await press('Enter', 'Enter', '\r');
    await game.until(() => document.querySelector('.ar-pack'));
    assert.equal(await focus(), 'cost');
    await escape();
    const closed = await view();
    assert.deepEqual([closed.list, closed.profile, await game.evaluate(() => document.activeElement.id)], [false, false, 'angel-roster-button']);
    noErrors(game);
  }),
];

const french = saveWith('french', (save) => { save.language = 'fr'; });
await Promise.all(checks);
// The second one is the smallest window the game allows.
for (const [width, height] of [[1280, 720], [1024, 576]]) await scenario(`small-french-${width}`, { savePath: french }, async ({ game, click, escape, view, shot }) => {
  await game.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(500);
  await shot('home');
  assert.equal(await game.evaluate(() => document.querySelector('#angel-roster-button').textContent), 'Anges');
  const opening = await game.evaluate(() => new Promise((done) => {
    const from = performance.now(), frames = [];
    let last = from, opened = 0;
    document.querySelector('#angel-roster-button').click();
    (function step() {
      const now = performance.now();
      frames.push(now - last);
      last = now;
      opened ||= document.querySelector('.ar-screen')?.open ? now - from : 0;
      if (opened && document.querySelector('.ar-working').textContent === '') done({ opened, estimated: now - from, slowest: Math.max(...frames) });
      else requestAnimationFrame(step);
    })();
  }));
  console.log(`     first opening: list after ${opening.opened.toFixed(0)} ms, estimates after ${opening.estimated.toFixed(0)} ms, slowest frame ${opening.slowest.toFixed(0)} ms`);
  await sleep(500);
  await shot('list');
  await click('.ar-flask');
  await game.until(() => document.querySelector('[data-part^=add-]'));
  await click('[data-part^=add-]');
  await click('.ar-queue .ss-button:not([hidden])');
  await sleep(300);
  await shot('cost');
  const cut = await game.evaluate(() => [...document.querySelectorAll('.ar-screen :is(button, small, .ar-worn, .ar-done, .ar-goal, .ar-shown, .ar-queue > span, .ar-pack span, .ar-ask, .ar-ask strong, .ar-ask p)')].filter((node) => node.scrollWidth > node.clientWidth + 1 && node.clientWidth).map((node) => node.textContent));
  assert.deepEqual([...new Set(cut)], []);
  assert.ok(await game.evaluate(() => { const list = document.querySelector('.ar-list'); return list.scrollWidth <= list.clientWidth && list.clientHeight > 180; }));
  const slowest = await game.evaluate(() => new Promise((done) => {
    const list = document.querySelector('.ar-list'), frames = [];
    let last = performance.now();
    (function step() { const now = performance.now(); frames.push(now - last); last = now; list.scrollTop += 120; if (frames.length < 100) requestAnimationFrame(step); else done(frames.sort((a, b) => b - a)); })();
  }));
  console.log(`     scrolling 278 rows: slowest frame ${slowest[0].toFixed(0)} ms, typical ${slowest[50].toFixed(0)} ms`);
  // Escape closes the question, then empties the search, then closes the list.
  await escape();
  assert.deepEqual([(await view()).list, await game.evaluate(() => document.querySelector('.ar-ask'))], [true, null]);
  await click('.ar-tools .name-search input');
  await game.cdp('Input.insertText', { text: 'eco' });
  await sleep(200);
  assert.ok(await game.evaluate(() => [...document.querySelectorAll('.ar-row strong')].every((node) => /eco/i.test(node.textContent)) && document.querySelectorAll('.ar-row').length > 0));
  await escape();
  assert.deepEqual([(await view()).list, await game.evaluate(() => document.querySelector('.ar-tools input').value)], [true, '']);
  await escape();
  assert.equal((await view()).list, false);
  noErrors(game);
});
