import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';

/**
 * Hash every script the extension catalog has ever put in a book's pages into
 * src/lib/preview/known-scripts.json. A book from elsewhere runs these without
 * asking (process/SCRIPT_EXPOSURE.md, phase 3); a book keeps the copy it was
 * made with, so past versions count. They are read from git's history, since
 * not every deploy was tagged.
 *
 * Run it after changing an extension's script asset or preview head
 * (`npm run build:known-scripts`); a unit test fails if it is out of date.
 */

const root = process.cwd();
const out = path.join(root, 'src', 'lib', 'preview', 'known-scripts.json');
const hash = data => createHash('sha256').update(data).digest('base64');
const git = (args, input) => execFileSync('git', args, { cwd: root, input, maxBuffer: 1 << 30 });

/** The files one extension.json names whose scripts reach a book's pages. */
function pageScripts(metaText) {
  const meta = JSON.parse(metaText);
  const assets = (Array.isArray(meta.assets) ? meta.assets : [])
    .filter(asset => /\.m?js$/.test(asset?.target ?? ''))
    .map(asset => asset.file);
  return typeof meta.previewHead === 'string' ? [...assets, meta.previewHead] : assets;
}

/** A script file's hash, or those of the inline scripts in a preview head. */
function hashesOf(name, data) {
  if (/\.m?js$/.test(name)) return [hash(data)];
  const inline = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  return Array.from(data.toString('utf8').matchAll(inline), match => hash(match[1]));
}

/** The content of each blob, read by a single git process. */
function readBlobs(ids) {
  const blobs = new Map();
  if (ids.length === 0) return blobs;
  const output = git(['cat-file', '--batch'], ids.join('\n') + '\n');
  let at = 0;
  for (const id of ids) {
    const lineEnd = output.indexOf(10, at);
    const size = Number(output.subarray(at, lineEnd).toString().split(' ')[2]);
    blobs.set(id, output.subarray(lineEnd + 1, lineEnd + 1 + size));
    at = lineEnd + 1 + size + 1;
  }
  return blobs;
}

// What is already listed stays: a shallow clone has no history to read it from.
const hashes = new Set(JSON.parse(await fs.readFile(out, 'utf8').catch(() => '[]')));

// Every version of every file under extensions/: path -> blob ids.
const versions = new Map();
const log = git([
  'log',
  '-m',
  '--raw',
  '--no-abbrev',
  '--no-renames',
  '--format=',
  'HEAD',
  '--',
  'extensions',
]);
for (const line of log.toString().split('\n')) {
  const match = /^:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) [AM]\t(.+)$/.exec(line);
  if (!match) continue;
  if (!versions.has(match[2])) versions.set(match[2], new Set());
  versions.get(match[2]).add(match[1]);
}
const metas = [...versions].filter(([file]) => /^extensions\/[^/]+\/extension\.json$/.test(file));
const metaBlobs = readBlobs([...new Set(metas.flatMap(([, ids]) => [...ids]))]);
const wanted = new Set();
for (const [file, ids] of metas) {
  for (const id of ids) {
    for (const name of pageScripts(metaBlobs.get(id).toString())) {
      wanted.add(`${path.posix.dirname(file)}/${name}`);
    }
  }
}
const scripts = [...wanted].flatMap(file => [...(versions.get(file) ?? [])].map(id => [file, id]));
const scriptBlobs = readBlobs([...new Set(scripts.map(([, id]) => id))]);
for (const [file, id] of scripts)
  for (const h of hashesOf(file, scriptBlobs.get(id))) hashes.add(h);

// And the files as they are now, committed or not.
for (const entry of await fs.readdir(path.join(root, 'extensions'), { withFileTypes: true })) {
  const dir = path.join(root, 'extensions', entry.name);
  const meta = await fs.readFile(path.join(dir, 'extension.json'), 'utf8').catch(() => null);
  if (meta === null) continue;
  for (const name of pageScripts(meta)) {
    for (const h of hashesOf(name, await fs.readFile(path.join(dir, name)))) hashes.add(h);
  }
}

await fs.writeFile(out, JSON.stringify([...hashes].sort(), null, 2) + '\n');
console.log(`Wrote ${hashes.size} script hashes to ${path.relative(root, out)}`);
