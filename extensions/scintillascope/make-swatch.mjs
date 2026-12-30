#!/usr/bin/env node
/**
 * Draws swatch-rows.png, the swatch that comes with the extension: 24 rows, each
 * what an oscillator reads in one turn, left to right. White is on and black is
 * off for a value; a row with colour 'three' has its own rhythm in each of red,
 * green and blue.
 *
 *   node make-swatch.mjs
 *
 * A row's settings:
 * - shape: pulse (on, then off), pluck (jumps up and fades), swell (builds and
 *   cuts), wave, steps (holds a level, then jumps), wander or rainbow
 * - count: how many in a turn; width: how long each lasts, in hundredths of a turn
 * - soft: 0 to 100, softer edges, or for a pluck or swell a deeper curve
 * - rhythm: even, uneven or quickening; seed: another arrangement
 */
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const HIGH = 16; // pixels to a row

const row = (name, shape, settings) => ({ name, shape, count: 1, width: 5, soft: 0, rhythm: 'even', colour: 'mono', seed: 1, ...settings });
export const ROWS = [
  row('Slow colours', 'wander', { count: 5, colour: 'three', seed: 6 }),
  row('Busy colours', 'wander', { count: 13, colour: 'three', seed: 5 }),
  row('Rainbow', 'rainbow', {}),
  row('Eight blended colours', 'steps', { count: 8, soft: 70, colour: 'three', seed: 5 }),
  row('Slow wave', 'wave', {}),
  row('Three waves', 'wave', { count: 3 }),
  row('One short gate', 'pulse', { width: 8 }),
  row('Half on, half off', 'pulse', { width: 50 }),
  row('Four gates', 'pulse', { count: 4, width: 12 }),
  row('Three soft steps', 'steps', { count: 3, soft: 55, seed: 2 }),
  row('Soft gates', 'pulse', { count: 3, width: 20, soft: 100 }),
  row('One spike', 'pulse', { width: 1.5 }),
  row('Four spikes', 'pulse', { count: 4, width: 1.5 }),
  row('Sixteen spikes', 'pulse', { count: 16, width: 1.5 }),
  row('Uneven spikes', 'pulse', { count: 7, width: 1.5, rhythm: 'uneven', seed: 3 }),
  row('Quickening spikes', 'pulse', { count: 12, width: 0.7, rhythm: 'quickening' }),
  row('Plucks', 'pluck', { count: 4, width: 12.2, soft: 75 }),
  row('Uneven plucks', 'pluck', { count: 7, width: 8, soft: 50, rhythm: 'uneven', seed: 4 }),
  row('Swells', 'swell', { count: 3, width: 25, soft: 50 }),
  row('Five steps', 'steps', { count: 5, seed: 2 }),
  row('Sixteen steps', 'steps', { count: 16, seed: 6 }),
  row('Wander', 'wander', { count: 9, seed: 7 }),
  row('Three gate rhythms', 'pulse', { count: 3, width: 11, rhythm: 'uneven', colour: 'three', seed: 5 }),
  row('Three spike rhythms', 'pulse', { count: 5, width: 1.5, rhythm: 'uneven', colour: 'three', seed: 6 }),
];

const N = 1024;
const clamp = n => Math.min(1, Math.max(0, n));
const ease = n => n * n * (3 - 2 * n);
const random = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** Where each pulse begins and how long it lasts, as shares of the turn. */
function events({ count, width, rhythm }, seed) {
  const next = random(seed);
  const long = width / 100;
  if (rhythm === 'quickening') return Array.from({ length: count }, (_, i) => [1 - (1 - i / count) ** 2, Math.min(long, 1)]);
  if (rhythm === 'even') return Array.from({ length: count }, (_, i) => [i / count, long]);
  // Uneven: places on a grid four times as fine, so it has a beat.
  const grid = Array.from({ length: count * 4 }, (_, i) => i);
  const picks = [0];
  grid.shift();
  while (picks.length < count) picks.push(grid.splice(Math.floor(next() * grid.length), 1)[0]);
  return picks.map(p => [p / (count * 4), long * (0.5 + next() * 1.1)]);
}

/** One track of a row: 1024 levels from 0 to 1. */
function track(row, channel) {
  const three = row.colour === 'three';
  const seed = row.seed * 7919 + (three ? channel * 101 : 0);
  const count = row.count + (three && ['pulse', 'pluck', 'swell'].includes(row.shape) ? channel : 0);
  const soft = row.soft / 100;
  const out = new Float32Array(N);
  if (row.shape === 'rainbow') {
    for (let i = 0; i < N; i++) {
      const k = (((row.count * i) / N) * 6 + [0, 4, 2][channel]) % 6;
      out[i] = clamp(Math.abs(k - 3) - 1);
    }
  } else if (row.shape === 'wave') {
    const shift = three ? channel / 3 : 0;
    for (let i = 0; i < N; i++) out[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * ((count * i) / N + shift));
  } else if (row.shape === 'steps' || row.shape === 'wander') {
    const next = random(seed);
    const levels = Array.from({ length: count }, () => next());
    const [low, high] = [Math.min(...levels), Math.max(...levels)];
    const at = i => (high > low ? (levels[((i % count) + count) % count] - low) / (high - low) : 0.5);
    const blend = row.shape === 'wander' ? 1 : soft;
    for (let i = 0; i < N; i++) {
      const place = (i / N) * count;
      const n = Math.floor(place);
      const part = place - n;
      const mix = blend ? ease(clamp((part - (1 - blend)) / blend)) : 0;
      out[i] = at(n) * (1 - mix) + at(n + 1) * mix;
    }
  } else {
    const list = events({ ...row, count }, seed);
    for (let i = 0; i < N; i++) {
      for (const [from, long] of list) {
        // Counted in whole pixels, so a sharp spike is the same width everywhere.
        const wide = Math.max(1, Math.round(long * N));
        const p = (i - Math.round(from * N) + N) % N;
        if (p >= wide) continue;
        const t = (p + 0.5) / wide;
        const edge = Math.max(soft / 2, 1e-6);
        const level = row.shape === 'pulse' ? ease(clamp(Math.min(t, 1 - t) / edge)) : row.shape === 'pluck' ? (1 - t) ** (1 + soft * 2) : t ** (1 + soft * 2);
        out[i] = Math.max(out[i], soft || row.shape !== 'pulse' ? level : 1);
      }
    }
  }
  return out;
}

/** A row's colours, as red, green and blue bytes. */
export function bytes(row) {
  const tracks = [0, 1, 2].map(c => track(row, c));
  const out = new Uint8Array(N * 3);
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(tracks[c][i] * 255);
  return out;
}

/** The picture as an uncompressed PNG holds it: each line begins with a 0, for no filter. */
export function lines() {
  return Buffer.concat(ROWS.flatMap(settings => Array(HIGH).fill(Buffer.from([0, ...bytes(settings)]))));
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const [size, check] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(data.length);
  check.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, check]);
}

if (process.argv[1] && import.meta.url.endsWith('/make-swatch.mjs') && process.argv[1].endsWith('make-swatch.mjs')) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(N, 0);
  head.writeUInt32BE(ROWS.length * HIGH, 4);
  head.set([8, 2, 0, 0, 0], 8); // 8 bits each of red, green and blue
  const png = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(lines(), { level: 9 })), chunk('IEND', Buffer.alloc(0))];
  writeFileSync(new URL('swatch-rows.png', import.meta.url), Buffer.concat(png));
}
