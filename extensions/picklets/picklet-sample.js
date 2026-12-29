/**
 * Generator: a picklet page to start from, made of pictures already in the
 * book. The first stays still at the back and the others move a little; one
 * called `thumb` goes last, where the reader drags. A book without pictures
 * gets the same lines with made-up names, to be changed.
 *
 * Options:
 *   format (select) — "markdown" | "textile" block wrapper
 */
function generateText(ctx, options) {
  const names = ctx.manifest
    .filter(item => item.mediaType.startsWith('image/'))
    .filter(item => !/\bcover-image\b/.test(String(item.properties || '')))
    .map(item => item.href.split('/').pop().replace(/\.[^.]*$/, ''))
    .filter(name => !/[\s"%>,]/.test(name));
  const pictures = names.filter(name => name !== 'thumb').slice(0, 4);
  const [back, ...others] = pictures.length > 0 ? pictures : ['background', 'boat', 'sun'];
  const page = ctx.viewport || { width: 320, height: 480 };

  const lines = [`${back} 0,0`];
  others.forEach((name, i) => {
    const y = 60 + i * 80;
    lines.push(`${name} ${40 + i * 40},${y} > ${100 - i * 40},${y + 20}`);
  });
  const x = page.width - 90;
  const y = page.height - 90;
  if (names.includes('thumb') || pictures.length === 0) {
    lines.push(`thumb ${x},${y} > ${x - 200},${y}`);
  }

  const body = lines.join('\n');
  return options && options.format === 'textile'
    ? `bc(picklet). ${body}\n`
    : `\`\`\` picklet\n${body}\n\`\`\`\n`;
}
