import { cp, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
await mkdir(resolve(root, 'public/models'), { recursive: true });
await cp(resolve(root, 'node_modules/@vladmandic/face-api/model'), resolve(root, 'public/models'), { recursive: true });
console.log('Face models copied to client/public/models');
