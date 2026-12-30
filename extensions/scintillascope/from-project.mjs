#!/usr/bin/env node
/**
 * Writes a scintillascope block from a project file of the original 2013
 * Scintillascope web app, version 0.1.14, whose arithmetic this follows. Whatever
 * can't be carried over, or is a guess, is listed.
 *
 *   node from-project.mjs <project.json> [swatch, such as Images/swatch.jpg]
 */
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const LETTERS = 'abcdefghijklmnopqrstuvwyz';
/**
 * The original turned speed 1 by 1/(2 pi) radians a second, and painted every second frame of a 60 Hz screen.
 * Everything up to the still is painted before the page shows, so it comes sooner than usual: 1200 steps, as in
 * a painting that leaves out both settings.
 */
const SETTINGS = [`turn: ${(4 * Math.PI ** 2).toFixed(2)}s`, 'marks: 30', 'still: 40s', 'background: #808080'];
/** Discs and sprites were sized in pixels, whatever the painting's size. This is the height of its first page. */
const HIGH = 512;
const BLENDS = { lighter: 'lighter', darker: 'darker', 'destination-out': 'erase' };
const tidy = n => String(Math.round(n * 10000) / 10000);

/** The width and height of a PNG, GIF or JPEG, or null. @param {Buffer} data */
export function pictureSize(data) {
  if (data.length > 24 && data.readUInt32BE(0) === 0x89504e47) return [data.readUInt32BE(16), data.readUInt32BE(20)];
  if (data.length > 10 && data.toString('latin1', 0, 3) === 'GIF') return [data.readUInt16LE(6), data.readUInt16LE(8)];
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return null;
  for (let at = 2; at + 9 < data.length && data[at] === 0xff; at += 2 + data.readUInt16BE(at + 2)) {
    const kind = data[at + 1];
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return [data.readUInt16BE(at + 7), data.readUInt16BE(at + 5)];
  }
  return null;
}

/**
 * @param {object} project - the original's file, read
 * @param {(sheet: string) => number[] | null} [sizeOf] - a sprite sheet's width and height in pixels, if it can be found
 */
export function blockFrom(project, title, swatch, sizeOf = () => null) {
  const left = [];
  const { oscillators, brushes } = project;
  if (oscillators.length > LETTERS.length) throw new Error('More oscillators than there are letters.');
  /** One value, where `full` is what the original's 255 comes to here. */
  const value = (p, name, brush, full = 1) => {
    const opacity = name === 'opacity';
    const heard = p.driver_id >= oscillators.length;
    if (heard) left.push(`${brush}: ${name} followed the sound, and now stays still`);
    if (p.driver_id < 0 || heard || !p.driver_output) {
      // Kept as 0 to 1 for opacity, and 0 to 255 for the rest. Only what is driven is scaled.
      const n = (opacity ? p.value : p.value / 255) * (p.driver_id < 0 ? 1 : p.scale);
      return tidy(full === 1 ? Math.min(1, n) : n * full);
    }
    if (opacity && p.invert) {
      left.push(`${brush}: opacity was inverted, which the original always painted solid`);
      return '1';
    }
    // A driven opacity was a hundredth of the reading, which runs to 255.
    const times = p.scale * full * (opacity ? 2.55 : 1);
    // It scaled before it inverted, and "flip" inverts first.
    const plus = p.invert ? (1 - p.scale) * full : 0;
    const channel = { 2: '.green', 3: '.blue' }[p.driver_output] || '';
    return `${p.invert ? 'flip ' : ''}${LETTERS[p.driver_id]}${channel}${tidy(times) === '1' ? '' : ` x ${tidy(times)}`}${plus > 0 ? ` + ${tidy(plus)}` : ''}`;
  };
  const lines = ['---', `title: ${title}`, `swatch: ${swatch}`, ...SETTINGS, '---', 'OSCILLATORS'];
  oscillators.forEach((o, i) => {
    const centre = [o.x.value, o.y.value];
    // 255 was the original's middle, a pixel short of ours.
    const moved = centre.some(c => Math.abs(c - 256) > 1) ? `   centre ${centre.join(' ')}` : '';
    // No start: each time the original ran, its oscillators began somewhere else.
    lines.push(`${LETTERS[i]}   ring ${o.radius.value}   speed ${tidy(o.radial_velocity.value)}${moved}`);
  });
  lines.push('', 'BRUSHES');
  for (const b of brushes) {
    const get = (name, full) => value(b[name], name, b.title, full);
    if (b.radius) {
      lines.push('disc', `  at       ${get('x')}, ${get('y')}`, `  size     ${get('radius')}`);
      if (BLENDS[b.blend_mode] !== 'erase') lines.push(`  colour   ${get('red')}, ${get('green')}, ${get('blue')}`);
    } else {
      const [across, down] = [b.columns.value, b.rows.value];
      // A frame was drawn as wide and high as its whole sheet, times its scales.
      const sheet = sizeOf(b.sprite_sheet);
      if (!sheet) left.push(`${b.title}: its size is a guess, because ${b.sprite_sheet} wasn't found`);
      const [wide, high] = sheet ? [get('xscale', sheet[0] / HIGH), get('yscale', sheet[1] / HIGH)] : [get('xscale'), get('yscale')];
      const same = ['value', 'driver_id', 'driver_output', 'scale', 'invert'].every(key => b.xscale[key] === b.yscale[key]);
      const size = same && (!sheet || across === down) ? wide : `${wide}, ${high}`;
      const frame = b.frame.driver_id < 0 ? Math.floor((b.frame.value / 256) * across * down) + 1 : get('frame');
      lines.push('sprite', `  sheet    Images/${basename(b.sprite_sheet)}, ${across} x ${down}`, `  frame    ${frame}`, `  at       ${get('x')}, ${get('y')}`);
      lines.push(`  size     ${size}`);
      const angle = get('angle');
      if (angle !== '0') lines.push(`  angle    ${angle}`);
      if ([b.xoffset, b.yoffset].some(offset => offset && (offset.driver_id >= 0 || offset.value !== 128))) left.push(`${b.title}: its offset, which "pivot" does now`);
    }
    lines.push(`  opacity  ${get('opacity')}`);
    if (BLENDS[b.blend_mode]) lines.push(`  blend    ${BLENDS[b.blend_mode]}`);
    else if (b.blend_mode && b.blend_mode !== 'source-over') left.push(`${b.title}: its blend, ${b.blend_mode}, and now paints normally`);
    lines.push('');
  }
  return { block: lines.join('\n').trimEnd() + '\n', left };
}

if (process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]))) {
  const [file, swatch] = process.argv.slice(2);
  if (!file) {
    console.error('Usage: node from-project.mjs <project.json> [swatch]');
    process.exit(2);
  }
  const project = JSON.parse(readFileSync(file, 'utf8'));
  const name = basename(file, '.json').replaceAll('_', ' ');
  // As the original's Dropbox folder had them: projects/ beside sprites/ and swatches/.
  const sizeOf = sheet => {
    const at = join(dirname(file), '..', sheet || '');
    return sheet && existsSync(at) ? pictureSize(readFileSync(at)) : null;
  };
  const { block, left } = blockFrom(project, name, swatch || `Images/${basename(project.tile || 'swatch.png')}`, sizeOf);
  for (const what of left) console.error(`Changed: ${what}`);
  process.stdout.write(block);
}
