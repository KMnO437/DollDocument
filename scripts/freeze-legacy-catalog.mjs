// Run only when deliberately reviewing a change to the frozen repository seed.
// Existing UUID assignments are reused; deleting/renaming a source key is an error.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const legacy = new URL('../dist/', import.meta.url);
const seed = new URL('../backend/catalog/seed/catalog.json', import.meta.url);
const read = name => readFileSync(new URL(name + '.js', legacy), 'utf8');
const {standardBodies, specialBodies, dolls, specialSkins, headData} = runInNewContext(
  ['body-data', 'data', 'head-data'].map(read).join('\n') + '\n;({standardBodies,specialBodies,dolls,specialSkins,headData})', {}, {timeout:1000});
const previous = new Map((existsSync(seed) ? JSON.parse(readFileSync(seed, 'utf8')) : []).map(row => [row.legacy_key, row.id]));
const rows = [];
const keys = new Set();
function add(kind, key, raw, asset = '', aliases = []) {
  const {id, series, name, img, image, ...details} = raw;
  if (!key || keys.has(key)) throw Error(`Missing/duplicate legacy mapping: ${key}`);
  if (asset && !existsSync(new URL(asset, legacy))) throw Error(`Missing image: ${asset}`);
  keys.add(key);
  rows.push({id:previous.get(key) ?? randomUUID(), legacy_key:key, aliases, kind, series, name:name ?? '', details, asset});
}
const skinSource = standardBodies.find(row => row.id === 'body-2');
if (!skinSource || skinSource.series !== '标签未定义') throw Error('Review missing/changed legacy skin source');
for (const [kind, items] of [['body', standardBodies], ['special', specialBodies]]) {
  for (const row of items) add(kind, row.id, row, '', row === skinSource ? ['series-body'] : []);
}
for (const row of specialSkins) add('skin', row.id, {...skinSource,...row});
for (const row of dolls) add('face', `face:${row.img}`, row, row.img, row.name ? [row.name] : []);
for (const [kind, group] of Object.entries(headData)) {
  for (const row of group.rows) add(kind, row.id, row, row.image ? `head-images/${row.image}` : '');
}
for (const key of previous.keys()) if (!keys.has(key)) throw Error(`Review removed legacy key: ${key}`);
// Similar titles are reported independently of the immutable mapping, never merged.
const titles = new Map();
for (const row of rows) {
  const title = [row.kind, row.series, row.name].join('/').normalize('NFKC').trim().toLowerCase();
  if (titles.has(title)) console.warn('Same title; kept distinct:', titles.get(title), row.legacy_key, title);
  else titles.set(title, row.legacy_key);
}
writeFileSync(seed, JSON.stringify(rows, null, 2) + '\n');
console.log(Object.fromEntries([...new Set(rows.map(row => row.kind))].map(kind => [kind, rows.filter(row => row.kind === kind).length])));
