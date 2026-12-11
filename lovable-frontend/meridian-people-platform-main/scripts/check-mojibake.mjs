import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src');
const markers = [
  /\u00e2[\u0080-\u00bf]/g,
  /\u00c3[\u0080-\u00bf]/g,
  /\u00c2[\u0080-\u00bf]/g,
  /\u00ef\u00bf\u00bd/g,
  /\u00f0\u009f/g,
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
