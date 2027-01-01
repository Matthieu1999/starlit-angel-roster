// Read-only access to the player's own app.asar. Extracted files go to .local/ (git-ignored), never to the repo.
// CLI: node tools/asar.mjs <app.asar> list [regex]
//      node tools/asar.mjs <app.asar> extract <regex> <outDir>
import { openSync, readSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export function openAsar(archive) {
  const fd = openSync(archive, 'r');
  const readAt = (length, position) => {
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, position);
    return buffer;
  };
  const head = readAt(16, 0);
  const dataStart = 8 + head.readUInt32LE(4);
  const root = JSON.parse(readAt(head.readUInt32LE(12), 16).toString('utf8'));
  const find = (path) => path.split('/').filter(Boolean).reduce((node, name) => node?.files?.[name], root);
  const files = [];
  (function walk(node, path) {
    for (const [name, child] of Object.entries(node.files)) {
      const full = path ? `${path}/${name}` : name;
      if (child.files) walk(child, full);
      else if (!child.unpacked) files.push({ path: full, size: child.size });
    }
  })(root, '');
  return {
    files,
    find,
    read(path) {
      const node = find(path);
      if (!node || node.files || node.unpacked) throw new Error(`Not a packed file: ${path}`);
      return readAt(node.size, dataStart + Number(node.offset));
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [archive, command, pattern = '', outDir] = process.argv.slice(2);
  const asar = openAsar(archive);
  const matches = asar.files.filter((file) => new RegExp(pattern).test(file.path));
  if (command === 'list') {
    for (const file of matches) console.log(`${file.size}\t${file.path}`);
  } else if (command === 'extract' && outDir) {
    const root = resolve(outDir);
    for (const file of matches) {
      const target = resolve(root, file.path);
      if (!target.startsWith(root + sep)) continue;
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, asar.read(file.path));
    }
    console.log(`${matches.length} files`);
  } else {
    throw new Error('Unknown command');
  }
}
