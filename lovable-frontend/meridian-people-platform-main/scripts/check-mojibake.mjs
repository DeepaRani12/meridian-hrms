import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const markers = [
  /\u00e2\u20ac/g,
  /\u00c3\u201a/g,
  /\u00c3\u0192/g,
  /\u00c2\u00b7/g,
  /\u00c5\u201c/g,
  /\u00c3\u00a9/g,
  /\u00c3\u00a2/g,
];
const textExtensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.json', '.css', '.html', '.md', '.svg']);
const failures = [];

async function scan(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await scan(file);
      continue;
    }
    if (!textExtensions.has(path.extname(entry.name).toLowerCase())) continue;

    const contents = await readFile(file, 'utf8');
    const count = markers.reduce((total, marker) => total + [...contents.matchAll(marker)].length, 0);
    if (count) failures.push(`${path.relative(root, file)}: ${count} mojibake marker(s)`);
  }
}

await scan(root);
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
} else {
  console.log('No mojibake markers found under src.');
}
