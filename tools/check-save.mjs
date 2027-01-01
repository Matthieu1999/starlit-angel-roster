// Checks the mod's data and estimates against the installed game, on a copy of a save. Local use only.
// Usage: node tools/check-save.mjs <app.asar> <copy of save.json> [ignore records set after this ISO time]
import assert from 'node:assert/strict';
import { startHarness } from './harness.mjs';

const [archive, savePath, until] = process.argv.slice(2);
const game = await startHarness({ archive, savePath, mod: 'mod' });
try {
  await game.until(() => window.battleStageReady === true, 60000);
  const report = await game.evaluate(async (until) => {
    const mod = (file) => import(StarlitMods.asset('angel-roster', file));
    const [{ connect, buildState, loadNames, baseStats }, { listRoster, forecastAll, raidGoal }] = await Promise.all([mod('game.mjs'), mod('roster.mjs')]);
    const times = {};
    const timed = async (name, work) => { const from = performance.now(); const value = await work(); times[name] = Math.round(performance.now() - from); return value; };
    const functions = await connect(StarlitMods.game);
    const save = await timed('loadGame', () => gameApi.loadGame());
    const assets = await timed('listAssets', () => gameApi.listAssets());
    if (until) for (const [id, entry] of Object.entries(save.satellite.byUnit)) if (entry.bestAt > Date.parse(until)) delete save.satellite.byUnit[id];
    const state = await timed('buildState', () => buildState(functions, save, assets));
    const nameOf = await timed('names', () => loadNames(functions, StarlitMods.game, state.language));
    const rows = await timed('listRoster', () => listRoster(functions, state, nameOf));
    // Longest time the page was held without a pause.
    let last = performance.now(), longest = 0;
    const estimates = {};
    await timed('forecastAll', () => forecastAll(functions, state, (id, estimate) => { estimates[id] = estimate; }, {
      pause: async () => { longest = Math.max(longest, performance.now() - last); await new Promise((done) => setTimeout(done, 0)); last = performance.now(); },
    }));
    const all = rows.map((row) => ({ ...row, after: estimates[row.id].best, fights: estimates[row.id].fights }));
    window.mine = Object.fromEntries(rows.map(({ id }) => [id, { damage: functions.soloReach(state, state.units[id], baseStats(functions, state.units[id])), level: state.units[id].constellation, favorite: state.units[id].favoriteSeconds }]));
    window.reach = functions.soloReach;
    return {
      owned: rows.length, twice: rows.length - new Set(rows.map((row) => row.id)).size, unnamed: rows.filter((row) => !row.name || row.name === row.id).length,
      neverTried: rows.filter((row) => !row.tried).length, raid: raidGoal(functions, state), inRaid: rows.filter((row) => row.inRaid).length,
      canProgress: all.filter((row) => row.after > row.best).length, newlyFinished: all.filter((row) => row.after >= 10 && row.best < 10).length,
      fights: all.reduce((sum, row) => sum + row.fights, 0), times, longestSliceMs: +longest.toFixed(1),
    };
  }, until);
  console.log(JSON.stringify(report, null, 1));

  // Compare with the state the game really uses. It is private, so the debugger looks it up in memory; no game code is changed.
  const { result: prototype } = await game.cdp('Runtime.evaluate', { expression: 'Object.prototype' });
  const { objects } = await game.cdp('Runtime.queryObjects', { prototypeObjectId: prototype.objectId });
  const { result, exceptionDetails } = await game.cdp('Runtime.callFunctionOn', {
    objectId: objects.objectId, returnByValue: true,
    functionDeclaration: `function () {
      const live = Array.prototype.find.call(this, (value) => { try { return Object.hasOwn(value, 'soloRun') && Object.hasOwn(value, 'battleMode') && Object.hasOwn(value, 'satellite'); } catch { return false; } });
      if (!live) return null;
      // The battle goes on meanwhile: skip who gained a level, or a minute as favorite, since the save was read.
      const out = { compared: 0, same: 0, moved: 0, different: [] };
      for (const [id, mine] of Object.entries(window.mine)) {
        const unit = live.units[id], use = unit.permanentItemUses || {};
        if (unit.constellation !== mine.level || unit.favoriteSeconds !== mine.favorite) { out.moved += 1; continue; }
        const stats = { attack: (unit.baseAttack + (use.attack_up || 0) * 100) * (1 + 100 * (unit.constellation - 1) / 998), speed: unit.baseSpeed + (use.speed_up || 0), critRate: Math.min(100, unit.baseCritRate + (use.crit_rate_up || 0) / 50), critMult: unit.baseCritMult + (use.crit_mult_up || 0) / 100 };
        const damage = window.reach(live, unit, stats);
        out.compared += 1;
        if (damage === mine.damage) out.same += 1; else out.different.push([id, damage, mine.damage]);
      }
      return out;
    }`,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description);
  console.log('against the live game state:', JSON.stringify(result.value));
  assert.equal(report.twice, 0);
  assert.equal(report.unnamed, 0);
  assert.ok(result.value?.compared > 0 && (until || result.value.different.length === 0), 'estimates differ from the live game state');
} finally {
  if (game.errors.length) console.log('page errors:', game.errors.slice(0, 5));
  await game.stop();
}
