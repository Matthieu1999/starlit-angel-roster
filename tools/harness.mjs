// Runs the player's installed game renderer in a separate browser, for tests only.
// Files are served straight from app.asar, the save is an in-memory copy and nothing is written back.
// Usage: import { startHarness } from './harness.mjs'
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, posix } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { openAsar } from './asar.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.woff2': 'font/woff2' };
const BROWSERS = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'];

// The main process builds the unit list from the archive. Run that same code against the archive index.
function mainProcessData(asar) {
  const fs = {
    existsSync: (path) => Boolean(asar.find(path)),
    readFileSync: (path, encoding) => (encoding ? asar.read(path).toString('utf8') : asar.read(path)),
    readdirSync: (path) => Object.entries(asar.find(path).files).map(([name, node]) => ({ name, isDirectory: () => Boolean(node.files), isFile: () => !node.files })),
  };
  const url = { pathToFileURL: (path) => ({ href: posix.join('/', path) }) };
  const load = (path) => {
    const module = { exports: {} };
    const require = (id) => ({ fs, path: posix, url, crypto })[id.replace(/^node:/, '')] ?? load(posix.join(posix.dirname(path), id));
    new Function('module', 'exports', 'require', '__dirname', asar.read(path).toString('utf8'))(module, module.exports, require, posix.dirname(path));
    return module.exports;
  };
  const main = asar.read('main.js').toString('utf8');
  const source = main.slice(main.indexOf('const ASSET_ROOT='), main.indexOf('const windowStatePath='));
  return {
    assets: new Function('fs', 'path', 'pathToFileURL', '__dirname', 'app', 'testProfileName', `${source};return listAssets()`)(fs, posix, url.pathToFileURL, '', { isPackaged: true }, null),
    objects: load('src/main/collection-objects.cjs').listCollectionObjects('data/collection-objects'),
    stars: load('src/main/stars.cjs').listStars('data/stars'),
  };
}

const bridge = `
window.__calls = { load: 0, save: 0 };
const get = (name) => fetch('/__harness/' + name).then((response) => response.json());
const known = {
  listAssets: () => get('assets'), listCollectionObjects: () => get('objects'), listStars: () => get('stars'),
  loadGame: () => { window.__calls.load += 1; return get('save'); },
  saveGame: async (text) => { window.__calls.save += 1; await fetch('/__harness/save', { method: 'POST', body: typeof text === 'string' ? text : JSON.stringify(text) }); return { success: true }; },
  isDev: async () => false, wasReopened: async () => false, achievementTestMode: async () => false, steamIsReady: async () => false,
  steamAchievementStatus: async () => ({ ready: false }), steamReadAchievements: async () => ({ ok: false, ids: [] }), steamUnlockAchievements: async () => ({ ok: false }),
  steamReportProgress: async () => ({ ok: false, done: [] }), getAppInfo: async () => ({ version: 'harness' }), listDisplays: async () => [],
  onCloseRequested: () => () => {}, onWindowState: (listener) => { window.__windowState = listener; }, alertAway: () => {}, setTitleBarText: () => {}, reportDiagnostics: undefined, titleBar: false,
  artMods: new Proxy({}, { get: (_, name) => async () => (name === 'list' ? [] : null) }),
};
window.gameApi = new Proxy(known, { get: (target, name) => (name in target ? target[name] : async () => null) });
`;

// `overlay` is a folder whose files replace the game's, as the Modloader does with the "files" folder of another mod.
export async function startHarness({ archive, savePath, mod, overlay, headless = true, size = [1600, 900] }) {
  const asar = openAsar(archive);
  const data = mainProcessData(asar);
  const { sum, saveFormat, ...save } = JSON.parse(readFileSync(savePath, 'utf8'));
  // A fresh checkpoint keeps the offline report from covering the page.
  if (save.offline) save.offline.checkpointAt = Date.now();
  const state = { save, saves: 0 };
  // Same load order as the Modloader 1.1.3: once the DOM is ready, .mjs files are imported and other scripts run in a function.
  const manifest = mod ? JSON.parse(readFileSync(join(mod, 'mod.json'), 'utf8')) : null;
  const loader = manifest ? `<script>addEventListener('DOMContentLoaded', async () => {
    const mod = ${JSON.stringify(manifest)}, at = (file) => new URL('/__mod/' + file, location.origin).href;
    window.StarlitMods = Object.freeze({ mods: [{ id: mod.id }], asset: (id, file) => at(file), game: (file) => new URL(file, document.baseURI).href });
    for (const file of mod.styles || []) document.head.append(Object.assign(document.createElement('link'), { rel: 'stylesheet', href: at(file) }));
    for (const file of mod.scripts || []) {
      if (file.endsWith('.mjs')) await import(at(file));
      else new Function(await (await fetch(at(file))).text())();
    }
  });</script>` : '';

  const server = createServer(async (request, response) => {
    const path = decodeURIComponent(new URL(request.url, 'http://local').pathname);
    const send = (status, type, body) => response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    if (path === '/__harness/save' && request.method === 'POST') {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      state.save = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      state.saves += 1;
      return send(200, 'application/json', '{}');
    }
    if (path === '/__harness/save') return send(200, 'application/json', JSON.stringify(state.save));
    if (path.startsWith('/__harness/')) return send(200, 'application/json', JSON.stringify(data[path.slice(11)] ?? null));
    if (path.startsWith('/__mod/') && mod) return send(200, TYPES[extname(path)] || 'text/plain', readFileSync(join(mod, posix.normalize(path.slice(6)))));
    const node = asar.find(path);
    const replaced = overlay && existsSync(join(overlay, posix.normalize(path))) && extname(path);
    if (!replaced && (!node || node.files || node.unpacked)) return send(404, 'text/plain', '');
    let body = replaced ? readFileSync(join(overlay, posix.normalize(path))) : asar.read(path);
    if (path === '/src/renderer/index.html') body = body.toString('utf8').replace(/<head>/i, `<head><script>${bridge}</script>${loader}`);
    send(200, TYPES[extname(path).toLowerCase()] || 'application/octet-stream', body);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const profile = mkdtempSync(join(tmpdir(), 'angel-roster-'));
  const browser = spawn(BROWSERS.find(existsSync), [
    ...(headless ? ['--headless=new'] : []), '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${size.join(',')}`,
    '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-extensions', '--disable-background-networking', '--disable-sync',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank',
  ], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  while (!existsSync(portFile)) await sleep(100);
  await sleep(200);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((target) => target.type === 'page');

  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
  const pending = new Map();
  const errors = [];
  let sequence = 0;
  socket.onmessage = ({ data: raw }) => {
    const message = JSON.parse(raw);
    if (message.id) {
      const { done, fail } = pending.get(message.id);
      pending.delete(message.id);
      return message.error ? fail(new Error(message.error.message)) : done(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') errors.push(message.params.args.map((arg) => arg.description || arg.value).join(' '));
  };
  const cdp = (method, params = {}) => new Promise((done, fail) => {
    const id = (sequence += 1);
    pending.set(id, { done, fail });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (fn, ...args) => {
    const { result, exceptionDetails } = await cdp('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
    return result.value;
  };
  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await cdp('Page.navigate', { url: `${origin}/src/renderer/index.html` });

  // The game page is the first history entry in the real window, so drop about:blank here too.
  await sleep(500);
  await cdp('Page.resetNavigationHistory');

  return {
    evaluate, cdp, errors, state,
    async until(fn, timeout = 60000, ...args) {
      for (const end = Date.now() + timeout; Date.now() < end; await sleep(100)) {
        const value = await evaluate(fn, ...args).catch(() => null);
        if (value) return value;
      }
      throw new Error(`Timed out: ${fn}`);
    },
    screenshot: async () => Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'),
    async stop() {
      await cdp('Browser.close').catch(() => {});
      socket.close();
      server.closeAllConnections();
      server.close();
      if (browser.exitCode === null) await Promise.race([new Promise((done) => browser.once('exit', done)), sleep(3000)]);
      if (browser.exitCode === null) browser.kill();
    },
  };
}
