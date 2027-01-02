// Starlit Archive: Idle Collector, unofficial "Angels" screen. The game saves by itself; this mod only reads the save and clicks the game's own buttons.
import { addHeaderButton, buildState, connect, copyResult, essencesUsed, essenceStock, fightEnd, findPage, gameReady, isBusy, isMini, leaveResult, loadNames, onLanguage, readAssets, readSave, startFight, useEssences, visitRaid, withEssences } from './game.mjs';
import { canProgress, essenceLines, forecast, forecastAll, LAST_ANGEL, listRoster, raidGoal, runQueue, winChance } from './roster.mjs';
import { createScreen, showNotice } from './screen.mjs';
import { textsFor } from './text.mjs';

const RESULT_MS = 1500; // Time to see the game's own result window before the list or the next fight.
const SAVE_TRIES = 5; // The game saves just after the fight, look again for up to 2 seconds.
const SAVE_WAIT_MS = 400;
const FREE_WAIT_MS = 500;
const PAINT_MS = 50;

const addressOf = (path) => window.StarlitMods.game(path);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const estimates = new Map();
let game, page, opener, assets, state, nameOf, screen, language, estimating;
let fought = new Map(); // Records before the last fights, by id.
const missed = new Map(); // Strength at the last fight that set no record, by id. Gone when the game closes.
let queue = null;
let adding = false; // Essences are being used.
let summary = null; // Queue result not shown yet because another screen was in front.

const bestOf = (id) => game.satelliteBest(state.satellite, id);
const attemptsOf = (id) => game.satelliteAttempts(state.satellite, id);
const wornBy = (id) => game.satelliteEquipped(state.satellite, id)?.order || 0;

const strengthOf = (id) => JSON.stringify([bestOf(id), essencesUsed(state.units[id])]);
// After a fight lost against the estimate, with the same record and essences, it also says the chance to win the next one.
function estimateOf(id, result = forecast(game, state, state.units[id])) {
  const best = bestOf(id);
  if (result.best <= best || missed.get(id) !== strengthOf(id)) return result;
  return { ...result, chance: winChance(game, state, state.units[id], best + 1) };
}

async function readRoster() {
  assets ||= await readAssets();
  state = buildState(game, await readSave(), assets);
  nameOf = await loadNames(game, addressOf, state.language);
  if (language === state.language) return;
  screen?.remove();
  screen = createScreen({
    game, addressOf, text: textsFor(state.language), assets, nameOf,
    onFight: guard(fight), onClose: () => estimating?.abort(), onCost: guard(costOf), onUse: guard(addEssences), onRaid: guard(openRaid), onStart: guard(startQueue), onStop: stopQueue,
  });
  language = state.language;
}
const rowOf = (row) => ({ ...row, estimate: estimates.get(row.id) });
function show() {
  screen.setRows(listRoster(game, state, nameOf).map(rowOf), raidGoal(game, state), fought);
}

async function estimate({ sortAfter }) {
  estimating?.abort();
  estimating = new AbortController();
  let done = 0;
  const finished = await forecastAll(game, state, (id, result) => {
    estimates.set(id, estimateOf(id, result));
    screen.setEstimate(id, estimates.get(id), (done += 1));
  }, estimating);
  if (!finished) return;
  screen.endEstimates();
  if (sortAfter && screen.isAtTop()) screen.rearrange();
}

async function open() {
  if (screen?.isOpen()) return;
  if (!queue && !summary) fought = new Map();
  await readRoster();
  show();
  screen.rearrange();
  screen.open();
  showSummary();
  await estimate({ sortAfter: !queue });
}

async function costOf(id) {
  const from = state;
  const stock = essenceStock(from);
  const expected = estimateOf(id);
  const lines = await essenceLines(game, from, from.units[id], expected, stock);
  return state === from ? { lines, stock, chance: expected.chance } : null;
}

// Uses the essences the player has just confirmed, never more, then reads them back from the save.
async function addEssences(id, uses) {
  if (queue || adding) return;
  const text = textsFor(language);
  const wanted = JSON.stringify(essencesUsed(withEssences(state.units[id], uses)));
  const isThere = () => JSON.stringify(essencesUsed(state.units[id])) === wanted;
  adding = true;
  screen.hold(true);
  screen.say(text.adding);
  try {
    await wait(PAINT_MS);
    await useEssences(page, id, nameOf.full(id), uses, (kind) => {
      screen.markUsed(kind);
      return wait(PAINT_MS);
    });
    for (let left = SAVE_TRIES; left; left -= 1) {
      await readRoster();
      if (isThere()) break;
      await wait(SAVE_WAIT_MS);
    }
  } finally {
    adding = false;
    screen.hold(false);
  }
  estimates.set(id, estimateOf(id));
  show();
  screen.say(isThere() ? text.added(nameOf(id)) : text.notAdded);
  screen.focus(id);
  // Estimates still running were made from the save as it was before.
  await estimate({ sortAfter: false });
}

// The game's raid window, over the list, for the favorite or else a raid member.
async function openRaid() {
  if (queue || adding) return;
  if (isBusy(page)) {
    screen.say(textsFor(language).busy);
    return;
  }
  const isFighting = await visitRaid(page, state.units[state.favoriteUnitId]?.constellation > 0 ? state.favoriteUnitId : game.raidMemberIds(state.satellite)[0]);
  if (!screen.isOpen()) return;
  if (isFighting) {
    screen.close(); // It would hide the battle.
    return;
  }
  // Angels can be equipped there.
  await readRoster();
  show();
  await estimate({ sortAfter: false });
}

// Reads the save again once this character's fight is in it; `best` is the record before it. False when the result on screen belongs to another fight.
async function readFight(id, attempts, best) {
  for (let left = SAVE_TRIES; left; left -= 1) {
    await readRoster();
    if (attemptsOf(id) > attempts) {
      if (bestOf(id) === best) missed.set(id, strengthOf(id));
      estimates.set(id, estimateOf(id));
      return true;
    }
    await wait(SAVE_WAIT_MS);
  }
  return false;
}

async function fight(id) {
  if (adding) return;
  const text = textsFor(language);
  if (queue || isBusy(page)) {
    screen.say(queue ? text.queueBusy : text.busy);
    return;
  }
  const attempts = attemptsOf(id);
  const best = bestOf(id);
  screen.close();
  const { started, reason } = startFight(page, id);
  if (!started) {
    screen.open();
    screen.say(reason || text.refused);
    return;
  }
  if (!(await fightEnd(page))) return;
  await wait(RESULT_MS);
  while (adding) await wait(PAINT_MS);
  // Nothing to bring back when the player already moved on.
  if (page.result.hidden) return;
  const result = copyResult(page);
  if (!(await readFight(id, attempts, best))) return;
  if (queue || page.result.hidden || covered() || isMini()) return;
  fought = new Map([[id, best]]);
  show();
  screen.open();
  screen.showResult(id, result);
  // Last, with the list already in front: the game then announces a Demon Gate instead of starting it out of sight.
  leaveResult(page);
  await estimate({ sortAfter: false });
}

const covered = () => !screen.isOpen() && game.isScreenInFront();

async function startQueue(ids) {
  if (queue || adding || !ids.length) return;
  const mine = (queue = { stopping: false, fights: 0 });
  fought = new Map();
  summary = null;
  let refusal = '';
  let complete = false;
  const onTurn = (index, id) => {
    Object.assign(mine, { id, turn: index + 1, total: ids.length, left: ids.slice(index) });
    drawQueue();
  };
  screen.close();
  try {
    complete = await runQueue(ids, { stopped: () => mine.stopping, onTurn, fight: async (id) => {
      const { reason, ...result } = await queueFight(id, mine);
      refusal = reason || '';
      return reason === undefined ? result : null;
    } });
  } finally {
    queue = null;
    drawQueue();
  }
  // Given up before the first result: stay in the game, as after a single fight.
  if (!mine.fights && !refusal) return;
  if (mine.fights) {
    const done = [...fought].map(([unitId, before]) => ({ unitId, before, after: bestOf(unitId), joined: before < LAST_ANGEL && game.isRaidMember(state.satellite, unitId) }));
    summary = { complete, done, fights: mine.fights, joined: done.filter(({ joined }) => joined), members: raidGoal(game, state).members };
  }
  const leave = () => { if (!page.result.hidden && !mine.lost) leaveResult(page); };
  const mustWait = covered() || isMini();
  if (mustWait) leave();
  while (covered() || isMini()) await wait(FREE_WAIT_MS);
  // The player may have opened the list, and seen the result, in the meantime.
  if (!summary && !refusal) return;
  show();
  screen.open();
  screen.say(refusal);
  showSummary();
  if (!mustWait) leave(); // After the list is open, as for a single fight.
  await estimate({ sortAfter: false });
}

// One fight of the queue. `reason` is there only when the queue has to end.
async function queueFight(id, mine) {
  // Another special battle or another screen of the game goes first.
  while (isBusy(page) || covered()) {
    if (mine.stopping) return { reason: '' };
    await wait(FREE_WAIT_MS);
  }
  const attempts = attemptsOf(id);
  const worn = wornBy(id);
  const best = bestOf(id);
  const { started, reason } = screen.aside(() => startFight(page, id));
  if (!started) return { reason: reason || textsFor(language).refused };
  if (!(await fightEnd(page))) return { reason: '' };
  await wait(RESULT_MS);
  // The player, or another mod, started another fight over this one: its result is theirs.
  if (!(await readFight(id, attempts, best))) {
    mine.lost = true;
    return { reason: '' };
  }
  mine.fights += 1;
  if (!fought.has(id)) fought.set(id, best);
  screen.untick(id);
  show();
  return { newAngel: wornBy(id) > worn, canProgress: canProgress({ best: bestOf(id), estimate: estimates.get(id) }) };
}

function stopQueue() {
  if (!queue) return;
  queue.stopping = true;
  drawQueue();
}

function drawQueue() {
  screen.setQueue(queue && { ...queue });
  if (!opener) return;
  const text = textsFor(document.documentElement.lang);
  opener.textContent = text.button + (queue ? ` ${queue.turn} / ${queue.total}` : '');
  opener.title = queue ? text.queueTip : '';
}

function showSummary() {
  if (!summary) return;
  screen.showSummary(summary);
  summary = null;
}

// Anything unexpected turns the mod off and leaves the game alone.
function turnOff(error) {
  console.error(`[Angel Roster] turned off: ${error.message}`);
  if (!opener) return;
  opener.remove();
  opener = null;
  if (screen?.isOpen()) screen.close();
  const text = textsFor(document.documentElement.lang);
  showNotice(text.off, text.back);
}
function guard(action) {
  return (...values) => action(...values).catch(turnOff);
}

async function start() {
  await gameReady();
  page = findPage();
  game = await connect(addressOf);
  if (game.satelliteDefinition().base !== LAST_ANGEL) throw new Error(`the solo challenge no longer has ${LAST_ANGEL} angels`);
  opener = addHeaderButton(page, guard(open));
  onLanguage((code) => { if (opener && !queue) opener.textContent = textsFor(code).button; });
}
start().catch(turnOff);
