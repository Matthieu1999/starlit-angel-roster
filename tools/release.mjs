// Checks that nothing from the game and nothing personal is about to be published, then builds the ZIP for the Modloader.
// Usage: node tools/release.mjs <app.asar>
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openAsar } from './asar.mjs';

const LOCAL = new Set(['.git', '.local', 'dist', 'node_modules']); // Same folders as in .gitignore.
const TEXT = new Set(['.mjs', '.js', '.css', '.json', '.md', '.yml', '']);
const SCREENSHOTS = /^docs\/images\/[a-z-]+\.jpg$/;
const MIN_COPY = 60; // Shorter lines of code can be the same by chance.
const PERSONAL = {
  'a Steam id': /7656119\d{10}/,
  'an e-mail address': /[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
  'a personal folder': /[a-z]:[\\/]+users[\\/]+(?!public)\w/i,
  'the Windows user name': new RegExp(`\\b${userInfo().username.replace(/\W/g, '\\$&')}\\b`, 'i'),
  'a save': /"(saveVersion|steamOwnerId|lastSaveTime)"\s*:/,
};
const squeeze = (text) => text.replace(/\s+/g, '');
const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

// `files` is a list of { path, bytes }, `game` what readGame returns. Returns the problems found, as sentences.
export function inspect(files, game) {
  const problems = [];
  for (const { path, bytes } of files) {
    const isText = TEXT.has(extname(path));
    if (!isText && !SCREENSHOTS.test(path)) problems.push(`${path}: unexpected kind of file`);
    if (game.sizes.has(bytes.length) && game.hashes(bytes.length).has(hashOf(bytes))) problems.push(`${path}: is a file of the game`);
    // Pictures are searched too: programs like to write names and paths in them.
    const text = bytes.toString(isText ? 'utf8' : 'latin1');
    for (const [what, pattern] of Object.entries(PERSONAL)) {
      if (!isText && what === 'an e-mail address') continue; // Compressed data looks like one now and then.
      if (pattern.test(text)) problems.push(`${path}: contains ${what}`);
    }
    if (!['.mjs', '.js', '.css'].includes(extname(path))) continue;
    text.split('\n').forEach((line, index) => {
      const code = squeeze(line);
      if (code.length >= MIN_COPY && game.code.includes(code)) problems.push(`${path}:${index + 1}: same code as in the game`);
    });
  }
  return problems;
}

export function readGame(asar) {
  const bySize = new Map();
  for (const { path, size } of asar.files) bySize.set(size, [...(bySize.get(size) || []), path]);
  return {
    sizes: bySize,
    hashes: (size) => new Set(bySize.get(size).map((path) => hashOf(asar.read(path)))),
    code: asar.files.filter(({ path }) => /\.(c|m)?js$|\.css$|\.html$/.test(path) && !path.includes('node_modules/')).map(({ path }) => squeeze(asar.read(path).toString('utf8'))).join('\n'),
  };
}

function listFiles(folder, prefix = '') {
  return readdirSync(folder, { withFileTypes: true }).filter(({ name }) => prefix || !LOCAL.has(name)).flatMap((entry) => {
    const path = prefix + entry.name;
    return entry.isDirectory() ? listFiles(join(folder, entry.name), `${path}/`) : [{ path, bytes: readFileSync(join(folder, entry.name)) }];
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const files = listFiles(root);
  const problems = inspect(files, readGame(openAsar(process.argv[2])));
  if (problems.length) {
    console.error(problems.join('\n'));
    console.error('Nothing built.');
    process.exit(1);
  }
  console.log(`${files.length} files checked: no game file, no copied code, no personal data.`);
  const { id, version } = JSON.parse(readFileSync(join(root, 'mod/mod.json'), 'utf8'));
  mkdirSync(join(root, 'dist'), { recursive: true });
  const zip = `dist/${id}-${version}.zip`;
  // The Modloader wants one folder with the mod's id. The tar of Windows also writes ZIP files.
  const stage = mkdtempSync(join(tmpdir(), 'angel-roster-release-'));
  const tar = (...options) => execFileSync(join(process.env.SystemRoot, 'System32/tar.exe'), options, { cwd: root, encoding: 'utf8' });
  try {
    cpSync(join(root, 'mod'), join(stage, id), { recursive: true });
    cpSync(join(root, 'LICENSE'), join(stage, id, 'LICENSE'));
    tar('-a', '-cf', zip, '-C', stage, id);
  } finally {
    rmSync(stage, { recursive: true });
  }
  console.log(`${zip}:\n${tar('-tf', zip)}`);
}
