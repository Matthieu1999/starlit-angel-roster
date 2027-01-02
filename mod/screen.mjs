// The roster screen and the result pop-up. They only show what they are given and report clicks.
import { angelFaceUrl, crestUrl, ESSENCES, essenceUrl, rarityLogo } from './game.mjs';
import { arrange, canProgress, FILTERS, isFinished, LAST_ANGEL, SAFE_CHANCE, SORTS } from './roster.mjs';
import { duration } from './text.mjs';

const RARITIES = [1, 2, 3, 4, 5];
const NEEDS_ESTIMATES = new Set(['canProgress', 'closeToLast']);
export const FIGHT_SECONDS = 23; // 1.6 s intro, 20 s fight, then the result and the next start.
export const fightsOf = (row) => row.estimate?.wins || 1;

function h(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
const button = (className, text, onclick, sound = 'select') => {
  const node = h('button', { type: 'button', className, textContent: text, onclick });
  node.dataset.uiSound = sound;
  return node;
};
const picture = (src, alt = '') => h('img', { src, alt, draggable: false, decoding: 'async' });

export function showNotice(message, close) {
  const dialog = h('dialog', { className: 'satellite-screen ar-popup' }, h('section', { className: 'ar-notice' }, h('p', { textContent: message }), button('ss-button', close, () => dialog.close(), 'close')));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

export function createScreen({ game, addressOf, text, assets, nameOf, onFight, onClose, onCost, onUse, onRaid, onStart, onStop }) {
  const cards = new Map(assets.map((asset) => [asset.id, asset]));
  const { angels } = game.satelliteDefinition();
  const faces = game.createFaceThumbs({ cardOf: (id) => ({ url: cards.get(id)?.fileUrl, rare: cards.get(id)?.rare }) });
  const view = { filters: new Set(), rarities: new Set(), sort: 'closest' };
  let rows = new Map();
  let nodes = new Map();
  let order = [];
  // Records before the last fights, by id: these rows are outlined.
  let fought = new Map();
  const ticked = new Set();
  let queue = null;
  const costs = new Map();
  let costShown = '';
  let asking = null; // Essences to confirm: { id, target, uses, effect }, then `used` once confirmed: the kinds the game has used so far.

  function toggle(set, value, node) {
    if (!set.delete(value)) set.add(value);
    node.ariaPressed = String(set.has(value));
    rearrange();
  }
  const counts = {};
  const filterButtons = Object.keys(FILTERS).map((name) => {
    counts[name] = h('b');
    const node = button('ss-button', text.filters[name], () => toggle(view.filters, name, node));
    node.ariaPressed = 'false';
    node.append(counts[name]);
    return node;
  });
  const rarityButtons = RARITIES.map((rare) => {
    const node = button('', rarityLogo(addressOf, rare).alt, () => toggle(view.rarities, rare, node));
    node.ariaPressed = 'false';
    node.style.setProperty('--tone', `var(--rare${rare})`);
    return node;
  });
  const search = game.createNameSearch({ t: () => text.search, onChange: rearrange });
  const sort = h('select', { ariaLabel: text.sort, onchange: () => { view.sort = sort.value; rearrange(); } }, ...Object.keys(SORTS).map((name) => h('option', { value: name, textContent: text.sorts[name] })));
  const shown = h('span', { className: 'ar-shown' });
  const working = h('span', { className: 'ar-working' });
  const message = h('span', { className: 'ss-message', role: 'status' });
  const list = h('ul', { className: 'ar-list' });
  const empty = h('p', { className: 'ar-empty', textContent: text.empty });
  let hasRaid = false; // The game opens the raid with the first member.
  const goal = button('ar-goal', '', () => onRaid(), 'page');
  const queueInfo = h('span', { role: 'status' });
  const tickAll = button('ss-button', '', () => { for (const id of risers()) ticked.add(id); drawTicks(); });
  const untick = button('ss-button', text.queueClear, () => { ticked.clear(); drawTicks(); });
  const start = button('ss-start', text.queueStart, () => onStart([...ticked]), 'none');
  const stop = button('ss-button', text.queueStop, () => onStop(), 'close');
  const section = (number, title, ...children) => h('div', {}, h('h3', {}, h('i', { textContent: number }), title), ...children);

  const dialog = h('dialog', { className: 'satellite-screen ar-screen', ariaLabel: text.title },
    h('div', { className: 'ss-scene' }, h('i', { className: 'ss-bg is-solo' }), h('i', { className: 'ar-shade' })),
    h('header', { className: 'ss-top' },
      game.createScreenBack({ label: text.back, onClick: () => back(), sound: 'close' }),
      h('div', { className: 'ss-title' }, h('span', { className: 'ss-eyebrow', textContent: text.eyebrow }), h('h2', { textContent: text.title })),
      goal),
    h('div', { className: 'ar-body' },
      h('aside', { className: 'ar-side' },
        section('01', text.show, ...filterButtons),
        section('02', text.rarity, h('div', { className: 'ar-rare' }, ...rarityButtons)),
        h('p', { className: 'ar-note', textContent: text.note })),
      h('main', { className: 'ar-main' },
        h('div', { className: 'ar-tools' }, shown, working, message, search.node, sort),
        list, empty,
        h('div', { className: 'ar-queue' }, queueInfo, tickAll, untick, start, stop))));
  const popup = h('dialog', { className: 'satellite-screen ar-popup' });
  popup.addEventListener('click', (event) => { if (event.target === popup) popup.close(); });
  popup.addEventListener('close', () => { for (const id of fought.keys()) nodes.get(id)?.querySelector('[data-part=fight]')?.focus({ preventScroll: true }); });
  document.body.append(dialog, popup);
  // The game's own result tiles, with the mod's title.
  const words = { 'satellite.allRecords': text.fightsDone, 'satellite.allJoined': text.joined, 'satellite.tabRaid': text.raidTeam };
  const summary = game.createSatelliteAllResult({
    dialog,
    state: { units: Object.fromEntries(assets.map(({ id, fileUrl, rare }) => [id, { name: nameOf(id), fileUrl, rare }])) },
    translate: (key, values) => words[key] ?? String(values.count),
    formatNumber: String,
  });
  const summaryTitle = dialog.querySelector('.ssa-title');
  summaryTitle.id = 'angel-roster-summary'; // The game's own screen already uses the original id.
  dialog.querySelector('.ssa-grid').setAttribute('aria-labelledby', summaryTitle.id);
  game.stepBackOnEscape(dialog, { step: back, close() {} });
  game.stepBackOnEscape(popup, { step: () => popup.close(), close() {} });

  function back() {
    if (dialog.inert) return;
    if (asking) ask(null);
    else if (!summary.hide()) close();
  }
  function close() {
    summary.hide();
    if (asking) ask(null);
    popup.close();
    dialog.close();
    onClose();
  }

  function drawPath(row) {
    const expected = Math.max(row.best, row.estimate?.best || 0);
    const path = h('div', { className: 'ar-path', role: 'img', ariaLabel: text.record(row.best) },
      ...Array.from({ length: LAST_ANGEL }, (_, index) => h('i', { className: index < row.best ? 'is-won' : index < expected ? 'is-expected' : '' })));
    const end = (count) => `${(Math.max(0, count - 1) / (LAST_ANGEL - 1)) * 100}%`;
    path.style.setProperty('--won', end(row.best));
    path.style.setProperty('--expected', end(expected));
    return path;
  }

  function part(name, node) {
    node.dataset.part = name;
    return node;
  }

  const drawEssence = (id, count, className = '', sign = '') => h('span', { className, title: text.essences[id] }, picture(essenceUrl(addressOf, id), text.essences[id]), h('b', { textContent: sign + count.toLocaleString() }));
  function drawPack(label, pack, stock, offer = [], sign = '') {
    return h('div', { className: 'ar-pack' }, h('span', { textContent: label }), ...(pack
      ? Object.keys(ESSENCES).map((id) => drawEssence(id, pack[id], stock?.[id] < pack[id] ? 'is-short' : '', sign))
      : [h('em', { textContent: text.costNever })]), ...offer);
  }
  function effectOf(target, { isChance, reaches, from, to }) {
    if (isChance) return text.chanceFor(from, to);
    return reaches ? text.shouldBeat(target) : text.damageFor(target, Math.floor(from * 100), Math.floor(to * 100));
  }
  const isAdding = (id) => asking?.id === id && Boolean(asking.used);
  function drawOffer(row, target, offer) {
    const effect = effectOf(target, offer);
    const add = part(`add-${target}`, button(offer.isWhole ? 'ss-start' : 'ss-button', offer.isWhole ? text.add : text.addStock, () => ask({ id: row.id, target, uses: offer.uses, effect })));
    add.disabled = Boolean(queue) || isAdding(row.id);
    return [h('small', { textContent: effect }), add];
  }
  // Essences are gone for good once used: nothing is used without this question, which names the exact amounts.
  // Once confirmed it stays until the new amounts are there, and ticks each essence the game has used.
  function drawQuestion(row) {
    const { uses, used, effect } = asking;
    return h('div', { className: 'ar-ask', role: 'group', ariaLabel: text.useAsk(row.name) },
      h('div', {}, h('strong', { textContent: text.useAsk(row.name) }), h('p', {}, ...Object.keys(uses).filter((id) => uses[id]).map((id) => drawEssence(id, uses[id], used?.includes(id) ? 'is-used' : ''))), h('small', { textContent: `${text.useForGood} ${effect}` })),
      ...(used ? [h('em', { textContent: text.adding })] : [
        part('use-no', button('ss-button', text.useNo, () => ask(null), 'close')),
        part('use-yes', button('ss-start', text.useYes, () => {
          if (!asking || asking.used) return;
          asking = { ...asking, used: [] };
          refresh(row.id);
          onUse(row.id, uses);
        }, 'none'))]));
  }
  function drawCost(row) {
    const cost = costs.get(row.id);
    if (!cost) return h('div', { className: 'ar-cost', textContent: text.computing });
    const panel = h('div', { className: 'ar-cost' });
    if (cost.chance >= SAFE_CHANCE) panel.append(h('p', { textContent: text.unlucky(cost.chance) }));
    else if (!cost.lines.length) panel.append(h('p', { textContent: text.noneNeeded(LAST_ANGEL) }));
    panel.append(...cost.lines.map(({ target, chance, pack, offer }) => drawPack(chance ? text.costSafer(target) : text.costTo(target), pack, cost.stock, offer && drawOffer(row, target, offer), chance && '+')), drawPack(text.costStock, cost.stock));
    if (asking?.id === row.id) panel.append(drawQuestion(row));
    return panel;
  }
  // Opens or closes the question. Cancel gets the focus, so that Enter does not use anything by mistake.
  function ask(next) {
    const { id, target } = next || asking;
    asking = next;
    refresh(id);
    const focused = nodes.get(id)?.querySelector(`[data-part=${next ? 'use-no' : `add-${target}`}]`);
    focused?.focus({ preventScroll: true });
    if (next) nodes.get(id).scrollIntoView({ block: 'nearest' });
  }
  async function toggleCost(id) {
    const before = costShown;
    asking = null;
    costShown = before === id ? '' : id;
    for (const changed of [before, costShown]) if (changed) refresh(changed);
    if (!costShown) return;
    await loadCost(id);
    nodes.get(id)?.scrollIntoView({ block: 'nearest' });
  }
  async function loadCost(id) {
    const cost = costs.get(id) || await onCost(id);
    if (!cost) return;
    costs.set(id, cost);
    refresh(id);
  }

  // Everything a row shows, to redraw it only when that changes.
  function lookOf(row) {
    const { estimate, ...rest } = row;
    const cost = row.id === costShown;
    return JSON.stringify([rest, estimate && [estimate.best, estimate.wins, Math.floor(estimate.share * 100), estimate.chance], fought.get(row.id), ticked.has(row.id), queue && [queue.id === row.id], cost, cost && costs.get(row.id), asking?.id === row.id && asking]);
  }

  function drawRow(row) {
    const { estimate } = row;
    const finished = isFinished(row);
    const rises = canProgress(row);
    const worn = angels[row.equipped - 1];
    const isFighting = queue?.id === row.id;
    const node = h('li', { className: ['ar-row', fought.has(row.id) && 'is-fought', isFighting && 'is-fighting'].filter(Boolean).join(' ') });
    node.style.setProperty('--tone', `var(--rare${row.rare})`);

    const track = h('div', { className: 'ar-track' }, drawPath(row));
    if (FILTERS.closeToLast(row)) track.append(h('small', {}, `${text.share} `, h('b', { textContent: `${Math.floor(estimate.share * 100)}%` }), ` ${text.estimated}`));

    const score = h('p', {}, String(row.best));
    if (rises) score.append(h('small', { textContent: '→' }), h('em', { textContent: estimate.best }), h('small', { textContent: text.estimated }));
    else score.append(h('small', { textContent: `/ ${LAST_ANGEL}` }));
    let detail;
    if (isFighting) detail = h('small', { className: 'ar-tag', textContent: text.fighting });
    else if (row.best > fought.get(row.id)) detail = h('small', { className: 'ar-tag', textContent: text.newRecord(fought.get(row.id), row.best) });
    else if (finished) detail = h('small', { textContent: text.allDown });
    else if (!estimate) detail = h('small', { textContent: text.computing });
    else if (estimate.chance) detail = h('small', { className: 'ar-missed', textContent: text.missed(estimate.chance) });
    else detail = h('small', { textContent: [!row.tried && text.neverTried, rises ? text.fights(estimate.wins) : text.noProgress].filter(Boolean).join(' · ') });

    const logo = rarityLogo(addressOf, row.rare);
    const tick = part('tick', h('input', { type: 'checkbox', checked: ticked.has(row.id), disabled: Boolean(queue), ariaLabel: text.queueTick(row.name), onchange: () => { if (!ticked.delete(row.id)) ticked.add(row.id); drawTicks(); } }));
    node.append(
      finished ? h('i') : h('label', { className: 'ar-tick' }, tick),
      faces.dress(h('i', { className: 'ar-face' }), row.id),
      h('div', { className: 'ar-who' }, h('strong', { textContent: row.name, title: row.name }), h('span', {}, picture(logo.src, logo.alt), text.level(row.level))),
      track,
      h('div', { className: 'ar-score' }, score, detail),
      worn
        ? h('div', { className: 'ar-worn' }, picture(angelFaceUrl(addressOf, worn)), h('span', {}, nameOf(worn.unitId), h('b', { textContent: `+${Math.round(worn.damage * 100)}%` })))
        : h('div', { className: 'ar-worn is-none', textContent: text.noAngel }));
    if (finished) {
      node.append(h('div', { className: 'ar-done' }, picture(crestUrl(addressOf)), row.inRaid ? text.raidTeam : text.complete));
      return node;
    }
    const cost = part('cost', button('ss-button ar-flask', '', () => toggleCost(row.id)));
    cost.append(picture(essenceUrl(addressOf, 'attack_up')));
    cost.title = cost.ariaLabel = text.costOf(row.name);
    cost.ariaExpanded = String(row.id === costShown);
    const fight = part('fight', button(rises ? 'ss-start' : 'ss-button', text.fight, () => onFight(row.id), 'none'));
    fight.ariaLabel = text.fightWith(row.name);
    cost.disabled = fight.disabled = isAdding(row.id);
    node.append(cost, fight);
    if (row.id === costShown) node.append(drawCost(row));
    return node;
  }

  function refresh(id) {
    const row = rows.get(id);
    if (!row) return;
    const look = lookOf(row);
    const old = nodes.get(id);
    if (old?.look === look) return;
    const node = drawRow(row);
    node.look = look;
    nodes.set(id, node);
    if (!old) return;
    const focused = old.contains(document.activeElement) && document.activeElement.dataset.part;
    old.replaceWith(node);
    if (focused) node.querySelector(`[data-part=${focused}]`)?.focus({ preventScroll: true });
  }

  const risers = () => order.filter((id) => canProgress(rows.get(id)));
  function drawQueue() {
    const time = (ids) => duration(ids.reduce((sum, id) => sum + fightsOf(rows.get(id)), 0) * FIGHT_SECONDS);
    const ids = [...ticked].filter((id) => rows.has(id));
    if (!queue) queueInfo.textContent = ids.length ? text.queueReady(ids.length, time(ids)) : text.queueHint;
    else if (queue.stopping) queueInfo.textContent = text.queueStopping(nameOf(queue.id));
    else queueInfo.textContent = text.queueTurn(queue.turn, queue.total, nameOf(queue.id), time(queue.left));
    tickAll.textContent = text.queueTickAll(risers().length);
    tickAll.hidden = Boolean(queue) || ids.length > 0;
    untick.hidden = Boolean(queue) || !ids.length;
    start.hidden = Boolean(queue);
    start.disabled = !ids.length;
    stop.hidden = !queue;
    stop.disabled = Boolean(queue?.stopping);
    goal.disabled = Boolean(queue) || !hasRaid;
  }
  function drawTicks() {
    for (const id of rows.keys()) refresh(id);
    drawQueue();
  }

  function drawCounts() {
    const all = [...rows.values()];
    const known = all.every((row) => row.estimate);
    for (const [name, node] of Object.entries(counts)) node.textContent = known || !NEEDS_ESTIMATES.has(name) ? all.filter(FILTERS[name]).length : '…';
    shown.textContent = text.shown(order.length, rows.size);
    empty.hidden = order.length > 0;
    drawQueue();
  }

  function drawList() {
    order = order.filter((id) => nodes.has(id));
    // Moving nodes that are already in place would drop the focus.
    if (order.length !== list.children.length || order.some((id, index) => list.children[index] !== nodes.get(id))) list.replaceChildren(...order.map((id) => nodes.get(id)));
    drawCounts();
  }

  function rearrange() {
    order = arrange([...rows.values()], { ...view, matches: (name) => search.matches(name) }).map((row) => row.id);
    drawList();
    list.scrollTop = 0;
  }

  return {
    rearrange,
    close,
    isOpen: () => dialog.open,
    open() {
      message.textContent = '';
      if (!dialog.open) dialog.showModal();
    },
    say(words) { message.textContent = words; },
    // Closes the screen for the time of `work`, which clicks the game's pages, and puts it back in the same frame.
    aside(work) {
      if (!dialog.open) return work();
      const { scrollTop } = list;
      const focused = document.activeElement;
      dialog.close();
      try {
        return work();
      } finally {
        dialog.showModal();
        list.scrollTop = scrollTop;
        focused?.focus({ preventScroll: true });
      }
    },
    // New data, same order and scroll position. Only a new character has to find a place.
    setRows(next, { members, next: target }, lastFights) {
      const { scrollTop } = list;
      fought = lastFights;
      costs.clear();
      asking = null; // The amounts may have changed.
      const recruited = next.some(({ id }) => !rows.has(id));
      rows = new Map(next.map((row) => [row.id, row]));
      for (const id of ticked) if (!rows.has(id) || isFinished(rows.get(id))) ticked.delete(id);
      for (const id of nodes.keys()) if (!rows.has(id)) nodes.delete(id);
      for (const id of rows.keys()) refresh(id);
      if (costShown) loadCost(costShown);
      goal.replaceChildren(picture(crestUrl(addressOf)), h('b', {}, String(members), ...(target ? [h('small', { textContent: ` / ${target.members}` })] : [])),
        h('span', {}, h('span', { textContent: target ? text.raidGoal(target.angel) : text.raidFull }),
          ...(target ? [h('span', { className: 'ar-people', ariaHidden: 'true' }, ...Array.from({ length: target.members }, (_, index) => h('i', { className: index < members ? 'is-on' : '' })))] : [])), h('em', { textContent: text.openRaid }));
      hasRaid = members > 0;
      if (recruited) rearrange();
      else drawList();
      list.scrollTop = scrollTop;
    },
    // `next` is { id, turn, total, left, stopping } or null when no queue runs.
    setQueue(next) {
      queue = next;
      asking = null;
      if (queue) {
        summary.hide();
        popup.close();
      }
      drawTicks();
    },
    untick(id) { ticked.delete(id); },
    // No click and no key gets through while the game's pages are used behind the list.
    hold(on) { dialog.inert = on; },
    markUsed(kind) {
      asking = { ...asking, used: [...asking.used, kind] };
      refresh(asking.id);
    },
    focus(id) { nodes.get(id)?.querySelector('[data-part=cost]')?.focus({ preventScroll: true }); },
    setEstimate(id, estimate, done) {
      rows.get(id).estimate = estimate;
      refresh(id);
      working.textContent = text.estimating(done, rows.size);
    },
    endEstimates() {
      working.textContent = '';
      drawCounts();
    },
    isAtTop: () => list.scrollTop === 0,
    // The game's own result window, copied, with a way back to the list.
    showResult(id, { copy, retry, cleared }) {
      const angel = copy.lastElementChild;
      const actions = h('div', { className: 'ar-actions' }, button('ss-start', text.toList, () => popup.close(), 'close'));
      if (!isFinished(rows.get(id))) actions.append(button('ss-button', retry, () => { popup.close(); onFight(id); }, 'none'));
      const words = h('div', { className: 'ar-words' }, copy, actions);
      popup.ariaLabel = words.querySelector('h2').textContent;
      popup.replaceChildren(h('section', { className: `ar-result${cleared ? ' is-cleared' : ''}` }, words, angel));
      popup.showModal();
    },
    // Everyone who finished a fight, with or without a new record.
    showSummary({ complete, done, fights, joined, members }) {
      words['satellite.all'] = complete ? text.queueDone : text.queueStopped;
      summary.show({ records: done, joined, members });
      const count = dialog.querySelector('.ssa-figures > div');
      count.querySelector('b').textContent = fights;
      count.after(h('div', {}, h('span', { textContent: text.newRecords }), h('b', { textContent: done.filter(({ before, after }) => after > before).length })));
      for (const gain of dialog.querySelectorAll('.ssa-gain')) gain.classList.toggle('is-same', gain.firstChild.textContent === gain.lastChild.textContent);
    },
    remove() {
      dialog.remove();
      popup.remove();
    },
  };
}
