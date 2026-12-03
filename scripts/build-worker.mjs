import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const output = path.join(root, 'dist');
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpeg': 'image/jpeg'
};

async function collect(directory, prefix = '') {
  const files = {};
  const entries = (await readdir(directory, {withFileTypes:true})).sort((a,b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'server') continue;
    const file = path.join(directory, entry.name);
    const route = prefix + '/' + entry.name;
    if (entry.isDirectory()) {
      Object.assign(files, await collect(file, route));
      continue;
    }
    const type = types[path.extname(entry.name)];
    if (!entry.isFile() || !type) continue;
    const binary = type.startsWith('image/');
    files[route] = { type, binary, body: await readFile(file, binary ? 'base64' : 'utf8') };
  }
  return files;
}

const assets = await collect(output);
const drafts = JSON.parse(await readFile(path.join(root, 'worker/rooted-drafts.json'), 'utf8'));
const worker = await readFile(path.join(root, 'worker/index.js'), 'utf8');
await mkdir(path.join(output, 'server'), {recursive:true});
await writeFile(path.join(output, 'server/index.js'),
  'const assets = ' + JSON.stringify(assets) + ';\n'
  + 'const rootedDrafts = ' + JSON.stringify(drafts) + ';\n'
  + worker, 'utf8');
