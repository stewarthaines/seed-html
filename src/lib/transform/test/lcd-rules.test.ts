/**
 * The lcd extension's rules: reading a block (parse.js), playing it (engine.js),
 * judging it (check-game.mjs), and every example in its SYNTAX.md.
 */
import { readdirSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it, vi } from 'vitest';
import {
  FIXTURES,
  Game,
  readKit,
  load,
  parse,
  randoms,
  read,
  run,
  shapes,
  source,
  unplayable,
} from './fixtures/lcd/lcd-support';

interface Checked {
  problems: { message: string }[];
  warnings: string[];
}
const checker = resolve('extensions/lcd/check-game.mjs');
const checking = (await import(/* @vite-ignore */ checker)) as {
  check(text: string, how: { games: number; share: number }): Checked;
};
/** Two half-length games each: enough here, and quick while coverage is measured. */
const check = (text: string) => checking.check(text, { games: 2, share: 0.5 });

const messages = (text: string) => parse(text).problems.map(p => p.message);
const HEAD = '---\nmisses: 3\npace: 700ms\n---\n';

describe('the games', () => {
  it('has a quick picker never miss in Windfall, and an idle one lose', () => {
    for (let seed = 1; seed <= 4; seed++) {
      const good = new Game(load('windfall'), { random: randoms(seed) });
      good.press('start');
      run(good, 120, ms => {
        if (ms % 200) return;
        const [next] = good.paths
          .flatMap(p => p.on.map(m => ({ at: p.places[4], i: m.i })))
          .sort((a, b) => b.i - a.i);
        if (next && next.at !== good.player.at)
          good.press(next.at > good.player.at ? 'right' : 'left');
      });
      expect(good.misses).toBe(0);
      const idle = new Game(load('windfall'), { random: randoms(seed) });
      idle.press('start');
      let splat = false;
      run(idle, 240, () => {
        splat ||= [...idle.segments()].some(s => /^splat-a[13]$/.test(s));
      });
      expect([idle.state, splat]).toEqual(['over', true]);
    }
  });

  it('only opens Three Plates in ways that can be juggled', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const game = new Game(load('three-plates'), { random: randoms(seed) });
      game.press('start');
      run(game, 100, ms => {
        if (ms % 60) return;
        const [next] = game.paths
          .flatMap(p =>
            p.on.map(m => ({
              to: p.places[m.dir > 0 ? p.places.length - 1 : 0],
              t: m.dir > 0 ? p.places.length - 1 - m.i : m.i,
            }))
          )
          .sort((a, b) => a.t - b.t);
        const [want] = game.stances(next.to);
        if (want !== game.player.at) game.press(want > game.player.at ? 'right' : 'left');
      });
      expect(game.misses).toBe(0);
      expect(game.paths.filter(p => p.on.length)).toHaveLength(3);
    }
  });

  it('says when nobody could keep that many going', () => {
    expect(unplayable(load('three-plates'))).toEqual([]);
    const shorter = read('three-plates')
      .replace('p1-p9', 'p1-p8')
      .replace('q1-q7', 'q1-q6')
      .replace('m1-m5', 'm1-m4');
    expect(unplayable(parse(shorter).def)).toEqual([
      expect.stringMatching(/^Nobody could keep 3 going of "plate"/),
    ]);
    const rare = shorter.replace('p1-p8', 'p1-p38').replace('q1-q6', 'q1-q36');
    expect(unplayable(parse(rare.replace('m1-m4', 'm1-m30')).def)).toEqual([
      expect.stringMatching(/too rarely to check/),
    ]);
  });

  it('still reads the games agents wrote from SYNTAX.md alone', () => {
    const names = readdirSync(FIXTURES).filter(f => f.endsWith('.lcd'));
    expect(names).toHaveLength(8);
    for (const name of names) expect(messages(read(name.slice(0, -4)))).toEqual([]);
  });
});

describe('what a rule can do', () => {
  it('misses a mover part-way along its path', () => {
    const { def, problems } = parse(
      `${HEAD}PLAYER crew\nwalk a1-a3\nstart a2\nMOVERS\njumper z1 a1 y1 a2 y2 a3 x3   chance 30%, gap 6\nRULES\njumper misses crew at a1 or a2 or a3   miss, show thud here for 1s\njumper passes crew   score 1`
    );
    expect(problems).toEqual([]);
    expect(shapes(def)).toContain('thud-a2');
    const play = (follow: boolean) => {
      const game = new Game(def, { random: randoms(3) });
      game.press('start');
      run(game, 90, () => {
        const m = game.paths[0].on[0];
        const next = m && game.paths[0].places.slice(m.i).find(p => p[0] === 'a');
        if (follow && next && next !== game.player.at)
          game.press(next > game.player.at ? 'right' : 'left');
      });
      return game;
    };
    expect(play(true).misses).toBe(0);
    expect(play(true).score).toBeGreaterThan(20);
    expect([play(false).misses, play(false).score]).toEqual([3, 0]);
  });

  const road = (extra: string) =>
    `${HEAD}PLAYER hog\nwalk z1-z5, a1-a5, d1-d5\nclimb z1 a1 d1, z2 a2 d2, z3 a3 d3, z4 a4 d4, z5 a5 d5\nstart z3\nMOVERS\ncar a5-a1   chance 45%, gap 2\nRULES\ncar meets hog   miss\nhog reaches row d   score 5, show home here for 800ms, ${extra}go to start`;

  it.each([
    ['', true],
    ['clear movers, ', false],
  ])('empties the board only for a miss or "clear movers" (%j)', (extra, stays) => {
    const { def, problems } = parse(road(extra));
    expect(problems).toEqual([]);
    const game = new Game(def, { random: randoms(2) });
    game.press('start');
    run(game, 6);
    expect(game.paths[0].on.length).toBeGreaterThan(0);
    game.fire(game.rules[1], 'd3');
    expect(game.segments()).toContain('home-d3');
    run(game, 0.82);
    expect(game.state).toBe('play');
    expect(game.paths[0].on.length > 0).toBe(stays);
  });

  it('warns of a game that can be won without looking', () => {
    expect(check(road('clear movers, ')).warnings.join()).toMatch(/only presses up.*played blind/);
    expect(check(read('windfall')).warnings).toEqual([]);
  }, 20000);

  it('carries a plate from the stove to the hatch', () => {
    const [, part] = /```\n(COUNTERS\nplate[\s\S]*?)\n```/.exec(source('SYNTAX.md')) as string[];
    const text = `${HEAD}PLAYER cook\nwalk a0-a5\nstart a2\nMOVERS\ncat z1 a3 z2 chance 5%\n${part}\ncat passes cook   miss`;
    const { def, problems } = parse(text);
    expect(problems).toEqual([]);
    const game = new Game(def, { random: () => 0.99 });
    game.press('start');
    const go = (way: string, n: number) => {
      for (let i = 0; i < n; i++) game.press(way);
    };
    go('right', 3);
    expect(game.score).toBe(0);
    go('left', 5);
    expect(game.segments()).toContain('plate-1');
    go('right', 5);
    expect(game.score).toBe(3);
    expect(game.segments()).not.toContain('plate-1');
    const late = text.replace('reaches a5 with', 'reaches a5   score 1\ncook reaches a5 with');
    expect(messages(late)[0]).toMatch(/Put this rule, with its "with plate", above it/);
  });

  it.each([
    ['miss', 0],
    ['score 1', 1],
  ])('lets a jump clear what passes, unless it is a catch (%s)', (event, misses) => {
    const { def } = parse(
      `${HEAD}PLAYER cook\nwalk a0-a5\njump\nstart a2\nMOVERS\ncat a5-a0 chance 100%, gap 9\nRULES\ncat passes cook   ${event}\ncat ends   ${event === 'miss' ? 'score 1' : 'miss'}`
    );
    const game = new Game(def, { random: () => 0 });
    game.press('start');
    run(game, 6, () => {
      if (game.player.air === 0 && game.facing(game.paths[0])) game.press('jump');
    });
    expect([game.misses, game.score]).toEqual([misses, 1]);
  });

  it('never freezes on rules that set each other off', () => {
    const { def } = parse(read('windfall').replace('RULES', 'COUNTERS\nbin 1-1\n\nRULES'));
    const again = [
      { do: 'clear', name: 'bin' },
      { do: 'add', name: 'bin' },
    ];
    def.rules.push({ line: 99, on: 'full', name: 'bin', actions: again });
    const game = new Game(def);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    game.queue = [{ do: 'add', name: 'bin' }];
    game.next();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});

describe('mistakes', () => {
  it.each([
    ['drip meets worker ', 'drop meets worker ', /no mover called "drop"/],
    ['add cell', 'add sell', /no counter called "sell" to add/],
    ['chance 35%', 'chance maybe', /Can't read "chance maybe" for drip\. Expected "chance 40%"/],
    ['a6-a1', 'a6-b1', /joins two rows/],
    ['a6-a1', 'a6-a99999999', /The most in one run is 40/],
    ['a6-a1', 'aa6-aa1', /"aa6-aa1" is not a place/],
    ['reaches d0', 'reaches e0', /can't reach e0/],
    ['title: Peak Load', 'tittle: Peak Load', /no setting called "tittle"/],
    ['jumping   score 1', 'jumping   lose a life', /What a rule can do: score 1; miss/],
    ['drip meets worker ', 'when drip hits worker ', /starts with something that happens/],
    ['COUNTERS', 'COUNTER', /Did you mean COUNTERS\?/],
    ['misses: 3', 'misses: 0', /whole number, 1 or more/],
    [', never under 280', '', /pace would ease down to nothing/],
    ['clear cell, next round', 'next round', /would stay full/],
    ['clear cell, next round', 'clear cell, add cell, next round', /could go on for ever/],
  ])('reports %j written as %j, with its line', (from, to, expected) => {
    const text = read('peak-load');
    expect(text).toContain(from);
    const [first] = parse(text.replace(from, to)).problems;
    expect(first.message).toMatch(expected);
    expect(first.line).toBe(text.slice(0, text.indexOf(from)).split('\n').length);
  });

  it('reads # as a comment, but not inside a message', () => {
    const text = read('windfall').replace('score 1', 'score 1  # one each');
    expect(messages(text.replace('miss, show', 'miss, say "Apple #1 lost", show'))).toEqual([]);
  });

  it('takes the names of the buttons in the book’s language', () => {
    const { def, problems } = parse(
      read('windfall').replace('misses: 3', 'misses: 3\nleft: Links\nsound off: Ton aus')
    );
    expect(problems).toEqual([]);
    expect(def.labels).toEqual({ left: 'Links', 'sound off': 'Ton aus' });
  });
});

describe('SYNTAX.md', () => {
  const doc = source('SYNTAX.md');

  it('has examples that work', () => {
    const [, whole] = /``` lcd\n([\s\S]*?)\n```/.exec(doc) as string[];
    expect(whole.trim()).toBe(read('windfall').trim());
    const patterns = [...doc.matchAll(/\n```\n(PLAYER[\s\S]*?)\n```/g)].map(m => m[1]);
    expect(patterns).toHaveLength(4);
    for (const pattern of patterns) {
      const { problems, warnings } = check(
        `---\nmisses: 3\npace: 750ms, 30 less each round, never under 300\n---\n${pattern}`
      );
      expect([problems, warnings]).toEqual([[], []]);
    }
  }, 20000);

  it('shows the kit of its complete game', () => {
    const [, kit] = /```json\n([\s\S]*?)\n```/.exec(doc) as string[];
    expect(JSON.parse(kit)).toEqual(readKit('windfall'));
  });

  it('lists events and actions the parser takes', () => {
    const lists = doc.split('Events:')[1].split('### OPENING')[0];
    const listed = [...lists.matchAll(/^- `([^`]+)`/gm)].map(m => m[1]);
    expect(listed.length).toBeGreaterThan(12);
    for (const words of listed) {
      const player = /crew|picker/.exec(words)?.[0] ?? 'worker';
      const isEvent = /(passes|meets|misses|ends|reaches|is full|^every)/.test(words);
      const does = /is full/.test(words) ? 'clear cell' : 'score 1';
      const rules = isEvent
        ? `${words}   ${does}\nevery 7 points   miss`
        : `robot passes ${player}   ${words === 'miss' ? words : `miss, ${words}`}`;
      const text = `${HEAD}PLAYER ${player}\nwalk a0-a7\nclimb a0 d0\njump\nstart a0\nMOVERS\nrobot a7-a1 chance 40%\ndrip a1 a2 chance 40%\njumper a2-a6 chance 40%\napple a1-a5 chance 40%\nCOUNTERS\ncell 1-4\nCLOCK\nsun 1-7 over 90s\nRULES\n${rules}`;
      expect([words, messages(text)]).toEqual([words, []]);
    }
  });
});
