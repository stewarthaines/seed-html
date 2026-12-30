// Works out and paints a scintillascope's marks. The same step always paints the
// same marks, so a page can be painted ahead of time and carried on from there.
(function (root) {
  'use strict';
  /** Points kept for one turn, each a red, green and blue byte. */
  const POINTS = 1024;
  const clamp = n => Math.min(1, Math.max(0, n));

  /**
   * The colours around one oscillator's ring, clockwise from the top. Off the swatch it reads black.
   * @param {{ width: number, height: number, data: ArrayLike<number> }} image
   */
  function sampleRing(image, { ring, centre }) {
    const out = new Uint8Array(POINTS * 3);
    const at = (n, size) => Math.min(size - 1, Math.max(0, Math.floor((n / 512) * size)));
    for (let i = 0; i < POINTS; i++) {
      const angle = (i / POINTS) * 2 * Math.PI;
      const [x, y] = [centre[0] + ring * Math.sin(angle), centre[1] - ring * Math.cos(angle)];
      // A ring that only touches the edge is still on the swatch.
      if (Math.min(x, y) < -0.5 || Math.max(x, y) > 512.5) continue;
      const from = (at(y, image.height) * image.width + at(x, image.width)) * 4;
      for (let c = 0; c < 3; c++) out[i * 3 + c] = image.data[from + c];
    }
    return out;
  }

  /**
   * The colours along one row of a swatch ruled in rows, left to right, read through the row's middle.
   * @param {{ width: number, height: number, data: ArrayLike<number> }} image
   */
  function sampleRow(image, row, rows) {
    const out = new Uint8Array(POINTS * 3);
    const y = Math.min(image.height - 1, Math.floor(((row - 0.5) / rows) * image.height));
    for (let i = 0; i < POINTS; i++) {
      const from = (y * image.width + Math.floor(((i + 0.5) / POINTS) * image.width)) * 4;
      for (let c = 0; c < 3; c++) out[i * 3 + c] = image.data[from + c];
    }
    return out;
  }

  /** The colours each oscillator reads in one turn, by its name. */
  const sample = (image, { oscillators, rows }) =>
    Object.fromEntries(oscillators.map(o => [o.name, o.row ? sampleRow(image, o.row, Math.max(rows, o.row)) : sampleRing(image, o)]));

  const pack = bytes => btoa(String.fromCharCode(...bytes));
  const unpack = text => Uint8Array.from(atob(text), c => c.charCodeAt(0));

  class Painting {
    /**
     * @param {object} def - from parse.js
     * @param {Record<string, Uint8Array>} rings - what each oscillator reads in a turn, from `sample`
     * @param {Record<string, HTMLImageElement>} sheets - loaded sprite sheets, by the names the block gives them
     */
    constructor(def, rings, sheets = {}) {
      this.def = def;
      this.rings = rings;
      this.sheets = sheets;
      this.step = 0;
    }

    /**
     * What every oscillator reads at a step: name to [red, green, blue], 0 to 1.
     * Each brush makes one mark a step, and there are def.marks steps a second.
     */
    readings(step) {
      const out = {};
      for (const { name, speed, start } of this.def.oscillators) {
        const turns = start / 360 + (speed * step) / (this.def.marks * this.def.turn);
        const place = (((turns % 1) + 1) % 1) * POINTS;
        const i = Math.floor(place) % POINTS;
        const next = (i + 1) % POINTS;
        const part = place - Math.floor(place);
        const ring = this.rings[name];
        out[name] = [0, 1, 2].map(c => (ring[i * 3 + c] * (1 - part) + ring[next * 3 + c] * part) / 255);
      }
      return out;
    }

    /** The marks of one step, in brush order: places and sizes as shares of the page. */
    marks(step) {
      const readings = this.readings(step);
      const get = v => {
        if (typeof v === 'number') return v;
        const reading = readings[v.from][v.channel];
        return (v.flip ? 1 - reading : reading) * v.times + v.plus;
      };
      return this.def.brushes.map(b => {
        const mark = { x: get(b.at[0]), y: get(b.at[1]), opacity: clamp(get(b.opacity)), blend: b.blend };
        if (b.kind === 'disc') return { ...mark, size: Math.max(0, get(b.size)), colour: (b.colour || [0, 0, 0]).map(v => Math.round(clamp(get(v)) * 255)) };
        const frames = b.grid[0] * b.grid[1];
        const frame = typeof b.frame === 'number' ? b.frame - 1 : Math.min(frames - 1, Math.floor(clamp(get(b.frame)) * frames));
        return { ...mark, sheet: b.sheet, grid: b.grid, frame, size: b.size.map(v => Math.max(0, get(v))), angle: get(b.angle), pivot: b.pivot.map(get) };
      });
    }

    /** Fills the page with the background and goes back to the first step. */
    clear(context, width, height) {
      this.step = 0;
      context.globalAlpha = 1;
      context.globalCompositeOperation = 'source-over';
      context.fillStyle = this.def.background;
      context.fillRect(0, 0, width, height);
    }

    /** Paints the next steps over what is there. A mark of size 1 is as wide as the page's shorter side. */
    paint(context, width, height, steps) {
      const unit = Math.min(width, height);
      for (const end = this.step + steps; this.step < end; this.step++) {
        for (const mark of this.marks(this.step)) {
          if (!mark.opacity) continue;
          context.globalAlpha = mark.opacity;
          context.globalCompositeOperation = mark.blend;
          const [x, y] = [mark.x * width, mark.y * height];
          let reach = (mark.size * unit) / 2;
          if (mark.sheet) reach = this.stamp(context, mark, x, y, unit);
          else {
            context.fillStyle = `rgb(${mark.colour.join(',')})`;
            context.beginPath();
            context.arc(x, y, reach, 0, 2 * Math.PI);
            context.fill();
          }
          if (mark.blend === 'destination-out') this.mend(context, x, y, reach);
        }
      }
    }

    /** Puts the background behind what an erasing mark has rubbed out, so that the painting has no holes. */
    mend(context, x, y, reach) {
      const half = Math.ceil(reach) + 2;
      context.globalAlpha = 1;
      context.globalCompositeOperation = 'destination-over';
      context.fillStyle = this.def.background;
      context.fillRect(Math.floor(x) - half, Math.floor(y) - half, 2 * half + 1, 2 * half + 1);
    }

    /** Draws one frame of a sheet with its pivot at x, y, turned about that point. Returns how far from there it reaches. */
    stamp(context, { sheet, grid: [across, down], frame, size, angle, pivot }, x, y, unit) {
      const image = this.sheets[sheet];
      const [from, tall] = [image.naturalWidth / across, image.naturalHeight / down];
      const wide = size[0] * unit;
      // One size keeps the frame's shape.
      const high = size.length > 1 ? size[1] * unit : (wide * tall) / from;
      if (!wide || !high) return 0;
      context.save();
      context.imageSmoothingQuality = 'high';
      context.translate(x, y);
      context.rotate(angle * 2 * Math.PI);
      context.drawImage(image, (frame % across) * from, Math.floor(frame / across) * tall, from, tall, -pivot[0] * wide, -pivot[1] * high, wide, high);
      context.restore();
      return Math.hypot(Math.max(Math.abs(pivot[0]), Math.abs(1 - pivot[0])) * wide, Math.max(Math.abs(pivot[1]), Math.abs(1 - pivot[1])) * high);
    }
  }

  root.Scintillascope = { POINTS, sample, pack, unpack, Painting };
})(globalThis);
