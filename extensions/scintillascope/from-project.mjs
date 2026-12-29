#!/usr/bin/env node
/**
 * Writes a scintillascope block from a project file of the original 2013
 * Scintillascope web app. Whatever followed the sound, or whose meaning is a
 * guess, is listed.
 *
 *   node from-project.mjs <project.json> [swatch, such as Images/swatch.jpg]
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const LETTERS = 'abcdefghijklmnopqrstuvwyz';
const tidy = n => String(Math.round(n * 1000) / 1000);

export function blockFrom(project, title, swatch) {
  const left = [];
  const { oscillators, brushes } = project;
  if (oscillators.length > LETTERS.length) throw new Error('More oscillators than there are letters.');
  const value = (p, name, brush) => {
    if (p.driver_id >= oscillators.length) left.push(`${brush}: ${name} followed the sound, and now stays still`);
    // The original kept opacity as 0 to 1 and everything else as 0 to 255.
    if (p.driver_id < 0 || p.driver_id >= oscillators.length) return tidy(Math.min(1, (name === 'opacity' ? p.value : p.value / 255) * p.scale));
    const channel = { 2: '.green', 3: '.blue' }[p.driver_output] || '';
    return `${p.invert ? 'flip ' : ''}${LETTERS[p.driver_id]}${channel}${p.scale === 1 ? '' : ` x ${tidy(p.scale)}`}`;
  };
  const lines = ['---', `title: ${title}`, `swatch: ${swatch}`, '---', 'OSCILLATORS'];
  oscillators.forEach((o, i) => {
    const centre = [o.x.value, o.y.value];
    // 255 was the original's middle, a pixel short of ours.
    const moved = centre.some(c => Math.abs(c - 256) > 1) ? `   centre ${centre.join(' ')}` : '';
    lines.push(`${LETTERS[i]}   ring ${o.radius.value}   speed ${tidy(o.radial_velocity.value)}${moved}`);
  });
  lines.push('', 'BRUSHES');
  const blends = { lighter: 'lighter', darker: 'darker' };
  for (const b of brushes) {
    const get = name => value(b[name], name, b.title);
    if (b.radius) lines.push('disc', `  at       ${get('x')}, ${get('y')}`, `  size     ${get('radius')}`, `  colour   ${get('red')}, ${get('green')}, ${get('blue')}`);
    else {
      const [across, down] = [b.columns.value, b.rows.value];
      const [wide, high] = [get('xscale'), get('yscale')];
      // The original counted frames from 0.
      const frame = b.frame.driver_id < 0 ? (b.frame.value % (across * down)) + 1 : get('frame');
      lines.push('sprite', `  sheet    Images/${basename(b.sprite_sheet)}, ${across} x ${down}`, `  frame    ${frame}`, `  at       ${get('x')}, ${get('y')}`);
      lines.push(`  size     ${wide === high ? wide : `${wide}, ${high}`}`);
      const angle = get('angle');
      if (angle !== '0') lines.push(`  angle    ${angle}`);
      if (b.xoffset) left.push(`${b.title}: its offset, which "pivot" does now`);
    }
    lines.push(`  opacity  ${get('opacity')}`);
    if (blends[b.blend_mode]) lines.push(`  blend    ${blends[b.blend_mode]}`);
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
  const { block, left } = blockFrom(project, name, swatch || `Images/${basename(project.tile || 'swatch.png')}`);
  for (const what of left) console.error(`Changed: ${what}`);
  process.stdout.write(block);
}
