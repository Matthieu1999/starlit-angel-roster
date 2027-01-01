// The mod's own logic. No page and no game address here: `game` holds the functions returned by connect().
import { baseStats, essencePack, ESSENCES, withEssences } from './game.mjs';

const owned = (state) => Object.values(state.units).filter((unit) => unit.constellation > 0);

export function listRoster(game, state, nameOf) {
  return owned(state).map((unit) => ({
    id: unit.id,
    name: nameOf(unit.id),
    rare: unit.rare,
    level: unit.constellation,
    best: game.satelliteBest(state.satellite, unit.id),
    equipped: game.satelliteEquipped(state.satellite, unit.id)?.order || 0,
    tried: game.satelliteAttempts(state.satellite, unit.id) > 0,
    inRaid: game.isRaidMember(state.satellite, unit.id),
  }));
}

// How far this character should go, fighting again only while a new angel gets equipped. `state` is not changed.
// `wins` counts the fights that set a record; `fights` may include a last one that does not.
// `damage` is the last estimated damage, `share` the same over what the last angel needs, from 0 to 1.
export function forecast(game, state, unit) {
  const { base, angels } = game.satelliteDefinition();
  const record = state.satellite.byUnit[unit.id];
  const best = game.satelliteBest(state.satellite, unit.id);
  if (best >= base) return { best, fights: 0, wins: 0, share: 1 };
  const trial = { ...state, satellite: { ...state.satellite, byUnit: record ? { [unit.id]: { ...record } } : {} } };
  const stats = baseStats(game, unit);
  let fights = 0;
  let wins = 0;
  let result;
  do {
    result = game.commitSatelliteResult(trial, unit.id, game.soloReach(trial, unit, stats));
    fights += 1;
    if (result.record) wins += 1;
  } while (result.record && result.equippedNow && !result.complete);
  return { best: result.best, fights, wins, damage: result.totalDamage, share: Math.min(1, result.totalDamage / angels[base - 1].total) };
}

const breathe = () => new Promise((done) => setTimeout(done, 0));

// Smallest essence pack that should take this character to `target` angels, within 1%. Null when out of reach or stopped.
const MAX_ESSENCES = 2 ** 20;
export async function essenceCost(game, state, unit, target, { signal, pause = breathe } = {}) {
  const pack = (count) => essencePack(game, state, unit, count);
  const reaches = (count) => forecast(game, state, withEssences(unit, pack(count))).best >= target;
  let low = 0;
  let high = 1;
  while (!reaches(high)) {
    if (high >= MAX_ESSENCES || signal?.aborted) return null;
    low = high;
    high *= 2;
    await pause();
  }
  while (high - low > Math.max(1, high / 100)) {
    if (signal?.aborted) return null;
    const middle = Math.floor((low + high) / 2);
    if (reaches(middle)) high = middle;
    else low = middle;
    await pause();
  }
  return pack(high);
}

// What the stock allows toward `target`: the whole pack, or what there is of it. Null when there is nothing to add.
// `from` and `to` are the estimated damage over what that angel needs, before and after.
export function essenceOffer(game, state, unit, { target, pack }, stock) {
  if (!pack) return null;
  const uses = Object.fromEntries(Object.keys(ESSENCES).map((id) => [id, Math.min(pack[id], stock[id])]));
  if (!Object.values(uses).some((count) => count > 0)) return null;
  const goal = game.satelliteDefinition().angels[target - 1].total;
  const now = forecast(game, state, unit);
  const after = forecast(game, state, withEssences(unit, uses));
  const shareOf = ({ damage }) => Math.min(1, damage / goal);
  return { uses, isWhole: Object.keys(uses).every((id) => uses[id] === pack[id]), reaches: after.best >= target, from: shareOf(now), to: shareOf(after) };
}

// Estimates everyone in short slices so the game keeps drawing. Returns false when stopped through `signal`.
export async function forecastAll(game, state, onResult, { signal, sliceMs = 6, pause = breathe } = {}) {
  let since = performance.now();
  for (const unit of owned(state)) {
    if (signal?.aborted) return false;
    onResult(unit.id, forecast(game, state, unit));
    if (performance.now() - since < sliceMs) continue;
    await pause();
    since = performance.now();
  }
  return true;
}

// Members now, and the next raid angel that needs more of them (null once there are enough for all).
export function raidGoal(game, state) {
  const members = game.raidMemberIds(state.satellite).length;
  const next = game.satelliteDefinition().raid.find((angel) => angel.members > members);
  return { members, next: next ? { angel: next.angelOrder, members: next.members } : null };
}

// Rows below carry `estimate`, the forecast of that character, or nothing while it is being computed.
export const LAST_ANGEL = 10;
export const isFinished = (row) => row.best >= LAST_ANGEL;
const progress = (row) => (row.estimate ? row.estimate.best - row.best : 0);
const share = (row) => row.estimate?.share ?? -1;
export const canProgress = (row) => progress(row) > 0;

export const FILTERS = {
  canProgress,
  neverTried: (row) => !row.tried,
  closeToLast: (row) => !isFinished(row) && row.estimate?.best === LAST_ANGEL - 1,
  inRaid: (row) => row.inRaid,
};

export const SORTS = {
  closest: (a, b) => isFinished(a) - isFinished(b) || share(b) - share(a) || b.best - a.best,
  progress: (a, b) => progress(b) - progress(a) || share(b) - share(a),
  record: (a, b) => b.best - a.best || share(b) - share(a),
  level: (a, b) => b.level - a.level,
  name: () => 0,
};

// A character must pass every ticked filter; ticked rarities add up. `matches` tests the searched name.
export function arrange(rows, { filters, rarities, sort, matches = () => true }) {
  return rows
    .filter((row) => (!rarities.size || rarities.has(row.rare)) && matches(row.name.toLocaleLowerCase()) && [...filters].every((name) => FILTERS[name](row)))
    .sort((a, b) => SORTS[sort](a, b) || a.name.localeCompare(b.name));
}

// Runs real fights one after another. `stopped` is only read between two fights, so a running fight is never cut.
// Returns true when everyone had their turn. `fight` returns null when the game or the player interrupted it; a character fights again only with a newly equipped angel and a progress in sight.
export async function runQueue(ids, { fight, stopped, onTurn }) {
  for (const [index, id] of ids.entries()) {
    let again = true;
    while (again) {
      if (stopped()) return false;
      onTurn(index, id);
      const result = await fight(id);
      if (!result) return false;
      again = result.newAngel && result.canProgress;
    }
  }
  return true;
}
