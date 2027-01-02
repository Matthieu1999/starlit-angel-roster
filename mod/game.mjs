// Everything that relies on the game's own names and save layout is in this file, so a game update is checked in one place.
// Checked on game 1.3.1.

const MODULES = {
  'core/save.js': ['migrateSaveData'],
  'core/unit-names.js': ['loadUnitNameCatalog', 'getLocalizedUnitNameParts'],
  'systems/asterism.js': ['applyAsterismReach'],
  'systems/challenge.js': ['brokenSeals', 'getPermanentBonuses', 'permanentItemRoom'],
  'systems/elixir-well.js': ['dailyElixirs'],
  'systems/equipment.js': ['migrateUnitEquipment'],
  'systems/satellite.js': ['commitSatelliteResult', 'isRaidMember', 'normalizeSatelliteState', 'raidMemberIds', 'satelliteAttempts', 'satelliteBest', 'satelliteDefinition', 'satelliteEquipped'],
  'systems/satellite-all.js': ['soloFight', 'soloReach'],
  'ui/dialog-escape.js': ['stepBackOnEscape'],
  'ui/face-thumbs.js': ['createFaceThumbs'],
  'ui/name-search.js': ['createNameSearch'],
  'ui/satellite-all.js': ['createSatelliteAllResult'],
  'ui/screen-back.js': ['createScreenBack'],
  'ui/screen-cover.js': ['isScreenInFront'],
};
const NAMES = '../../data/unit-names.json';
const SATELLITE_ART = '../../data/ui/satellite/';
const RARITY = ['', 'c', 'uc', 'r', 'sr', 'lr'];

const PAGE = {
  trigger: '#challenge-button',
  profile: '#unit-detail-overlay',
  profileClose: '#unit-detail-close',
  solo: '#satellite-dialog',
  soloStart: '#satellite-dialog .ss-start',
  soloMessage: '#satellite-dialog .ss-message',
  raidTab: '#satellite-dialog .ss-tab:last-child',
  soloBack: '#satellite-dialog .screen-back',
  result: '#satellite-result',
  resultTitle: '#satellite-result h2',
  resultRetry: '#satellite-result .challenge-primary',
  resultLeave: '#satellite-result .challenge-secondary:last-child',
  itemsOpen: '#unit-detail-items',
  items: '#unit-items-dialog',
  itemsName: '#unit-items-dialog .challenge-item-name',
  itemsMessage: '#unit-items-dialog .challenge-item-message',
  itemsBack: '#unit-items-dialog .screen-back',
};
const itemCard = (id) => `#unit-items-dialog [data-item="${id}"]`;
const ANGEL_SLOT = '.unit-detail-gear-socket.is-angel';
const RESULT_CONTROLS = '.challenge-result-actions, .challenge-countdown';

// Private constants of systems/runtime.js.
const MAX_LEVEL = 999;
const ATTACK_BONUS_AT_MAX_LEVEL = 100;
const MAX_CRIT_RATE = 100;

// Returns the game functions the mod needs, or throws with the name of the first one that is gone.
export async function connect(addressOf, load = (address) => import(address)) {
  const game = {};
  for (const [path, names] of Object.entries(MODULES)) {
    const module = await load(addressOf(path));
    for (const name of names) {
      if (typeof module[name] !== 'function') throw new Error(`${path}: ${name} is missing`);
      game[name] = module[name];
    }
  }
  return game;
}

// Rebuilds, in memory, the part of the game state that solo fights depend on. Neither argument is changed.
export function buildState(game, save, assets) {
  const ids = assets.map((asset) => asset.id);
  const data = game.migrateSaveData(save || {}, ids);
  const { equipment, stars, pinboard, asterism, language, itemInventory, challengeProgress, favoriteUnitId } = data;
  const state = { equipment, stars, pinboard, asterism, language, itemInventory, challengeProgress, favoriteUnitId, satellite: game.normalizeSatelliteState(data.satellite, ids), units: {} };
  for (const asset of assets) {
    const saved = data.units?.[asset.id];
    const unit = {
      ...asset,
      ...saved,
      constellation: saved?.constellation || 0,
      element: asset.elements.includes(saved?.element) ? saved.element : asset.elements[0],
      elementOptions: asset.elements,
      trait: { ...asset.trait },
    };
    state.units[unit.id] = unit;
    game.applyAsterismReach(state, unit);
    game.migrateUnitEquipment(state.equipment, unit);
  }
  return state;
}

// Same as getBaseStatsWithConstellation in systems/runtime.js, which is private.
export function baseStats(game, unit) {
  const essence = game.getPermanentBonuses(unit);
  return {
    attack: (unit.attack + essence.attack) * (1 + (ATTACK_BONUS_AT_MAX_LEVEL * (unit.constellation - 1)) / (MAX_LEVEL - 1)),
    speed: unit.speed + essence.speed,
    critRate: Math.min(MAX_CRIT_RATE, unit.critRate + essence.critRate),
    critMult: unit.critMult + essence.critMult,
  };
}

// The game's essences, with the picture it uses for each.
export const ESSENCES = { attack_up: 'attack', crit_rate_up: 'crit-rate', crit_mult_up: 'crit-mult', speed_up: 'speed' };
export const essenceUrl = (addressOf, id) => addressOf(`../../data/ui/kit/elixir-${ESSENCES[id]}.png`);
export const essenceStock = (state) => Object.fromEntries(Object.keys(ESSENCES).map((id) => [id, state.itemInventory?.[id] || 0]));

// `count` essences of each kind, in the mix the game gives every day: fewer for speed, and none past 100% critical chance.
export function essencePack(game, state, unit, count) {
  const daily = game.dailyElixirs(Math.max(1, game.brokenSeals(state.challengeProgress)));
  const room = game.permanentItemRoom({ ...unit, baseCritRate: unit.critRate }, 'crit_rate_up');
  return { attack_up: count, crit_rate_up: Math.min(count, room), crit_mult_up: count, speed_up: Math.ceil((count * daily.speed_up) / daily.attack_up) };
}

export const essencesUsed = (unit) => Object.fromEntries(Object.keys(ESSENCES).map((id) => [id, unit.permanentItemUses?.[id] || 0]));
export function withEssences(unit, pack) {
  const used = essencesUsed(unit);
  return { ...unit, permanentItemUses: Object.fromEntries(Object.keys(ESSENCES).map((id) => [id, used[id] + pack[id]])) };
}

export async function loadNames(game, addressOf, language) {
  const catalog = await game.loadUnitNameCatalog(addressOf(NAMES));
  const parts = (id) => game.getLocalizedUnitNameParts(catalog, id, language);
  return Object.assign((id) => parts(id).shortName, { full: (id) => parts(id).fullName });
}

export const readSave = () => window.gameApi.loadGame();
export const readAssets = () => window.gameApi.listAssets();

export const crestUrl = (addressOf) => addressOf(`${SATELLITE_ART}crest.webp`);
export const angelFaceUrl = (addressOf, angel) => addressOf(`${SATELLITE_ART}face-${String(angel.angelOrder).padStart(2, '0')}.webp`);
export const rarityLogo = (addressOf, rare) => ({ alt: RARITY[rare].toUpperCase(), src: addressOf(`../../data/ui/rarity-labels-20261010-v2/rarity-${RARITY[rare]}-trimmed.png`) });

export async function gameReady() {
  while (window.battleStageReady !== true) await new Promise((done) => setTimeout(done, 500));
}

// Returns the game elements the mod reads or clicks, or throws with the selector that is gone.
export function findPage(root = document) {
  const page = {};
  for (const [name, selector] of Object.entries(PAGE)) {
    page[name] = root.querySelector(selector);
    if (!page[name]) throw new Error(`${selector} is missing`);
  }
  page.cards = {};
  for (const id of Object.keys(ESSENCES)) {
    const card = root.querySelector(itemCard(id));
    page.cards[id] = { amount: card?.querySelector('input'), use: card?.querySelector('.item-forge-use') };
    if (!page.cards[id].amount || !page.cards[id].use) throw new Error(`${itemCard(id)} is missing`);
  }
  return page;
}

export function addHeaderButton(page, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'angel-roster-button';
  button.className = 'collection-header-button';
  button.dataset.uiSound = 'open';
  button.addEventListener('click', onClick);
  page.trigger.after(button);
  return button;
}

export function onLanguage(listener) {
  const read = () => listener(document.documentElement.lang);
  new MutationObserver(read).observe(document.documentElement, { attributeFilter: ['lang'] });
  read();
}

// The game disables its Challenge button during every special battle (solo, raid, seal, Demon Gate).
// Starting a fight then would throw that battle away, so only the result screen of a finished solo fight is let through.
export const isBusy = (page) => page.trigger.disabled && page.result.hidden;

// The small window (F10) only shows the battle.
export const isMini = () => document.documentElement.dataset.windowMode === 'mini';

const isProfileOpen = (page) => page.profile.classList.contains('is-open');
function openProfile(page, id) {
  history.pushState({ ...history.state, __unitProfileRoute: true, unitId: id }, '', `#/unit/${encodeURIComponent(id)}`);
  dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
  if (!isProfileOpen(page)) history.back();
  return isProfileOpen(page);
}

// Opens this character's page and the Satellite Angels on top of it. The game picks the raid side for a raid member.
function openAngels(page, id) {
  if (!openProfile(page, id)) return false;
  const slot = page.profile.querySelector(ANGEL_SLOT);
  if (!slot) {
    page.profileClose.click();
    throw new Error(`${ANGEL_SLOT} is missing`);
  }
  slot.click();
  return true;
}

// Opens the game's raid window. Resolves when it closes, to true if a battle was started there.
export async function visitRaid(page, id) {
  if (!openAngels(page, id)) return false;
  if (page.solo.open) {
    if (page.solo.dataset.mode !== 'raid') page.raidTab.click();
    await new Promise((done) => page.solo.addEventListener('close', done, { once: true }));
  }
  // The game closes the character page itself when a battle starts.
  if (!isProfileOpen(page)) return true;
  page.profileClose.click();
  return false;
}

// Starts a real solo fight with the game's own buttons. Returns { started } or { started: false, reason }.
export function startFight(page, id) {
  if (!openAngels(page, id)) return { started: false, reason: '' };
  if (page.solo.open && page.solo.dataset.mode === 'solo') page.soloStart.click();
  if (!page.solo.open && !isProfileOpen(page)) return { started: true };
  const reason = page.solo.open ? page.soloMessage.textContent : '';
  if (page.solo.open) page.soloBack.click();
  page.profileClose.click();
  return { started: false, reason };
}

// Uses essences for good, with the game's own "Use items" screen. The game checks the stock and saves.
// That screen keeps the previous character when a page did not open, so the name it shows is checked before every click.
// One kind at a time: each use holds the game for about 0.3 s. `pause` gets the kind the game has just used and lets it draw.
// Stops at the first use the game refuses.
export async function useEssences(page, id, fullName, pack, pause) {
  if (!openProfile(page, id)) return;
  try {
    for (const [kind, count] of Object.entries(pack)) {
      if (!count) continue;
      if (!isProfileOpen(page)) return;
      const { amount, use } = page.cards[kind];
      page.itemsOpen.click();
      const isRight = page.items.open && page.itemsName.textContent === fullName;
      if (isRight) {
        amount.value = count;
        amount.dispatchEvent(new Event('input', { bubbles: true }));
        use.click();
      }
      const isUsed = isRight && page.itemsMessage.dataset.tone === 'ok';
      if (page.items.open) page.itemsBack.click();
      if (!isUsed) return;
      await pause(kind);
    }
  } finally {
    if (isProfileOpen(page)) page.profileClose.click();
  }
}

// Resolves to true when a result shows, to false when the game went back to normal battles without one.
export function fightEnd(page) {
  return new Promise((done) => {
    const observer = new MutationObserver(() => {
      if (page.result.hidden && page.trigger.disabled) return;
      observer.disconnect();
      done(!page.result.hidden);
    });
    observer.observe(page.result, { attributeFilter: ['hidden'] });
    observer.observe(page.trigger, { attributeFilter: ['disabled'] });
  });
}

// A copy of what the game's own result window says, without its buttons, in the player's language.
export function copyResult(page) {
  const copy = document.createDocumentFragment();
  for (const node of page.result.children) if (!node.matches(RESULT_CONTROLS)) copy.append(node.cloneNode(true));
  return { copy, retry: page.resultRetry.textContent, cleared: page.result.dataset.outcome === 'clear' };
}

export const leaveResult = (page) => page.resultLeave.click();
