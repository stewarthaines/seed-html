import { afterAll, beforeAll, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// The real command, run from a copy of the package with a stand-in for the
// built app, which is only there once the package has been assembled.
let dir;
let server;
let port;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'seed-html-serve-'));
  for (const part of ['bin', 'lib', 'package.json']) {
    cpSync(resolve('npm-package', part), join(dir, part), { recursive: true });
  }
  mkdirSync(join(dir, 'dist'));
  writeFileSync(join(dir, 'dist', 'index.html'), 'the app');

  server = spawn(process.execPath, [join(dir, 'bin', 'seed-html.mjs'), '--no-open']);
  port = await new Promise((done, fail) => {
    let output = '';
    server.stdout.on('data', chunk => {
      output += chunk;
      const found = output.match(/localhost:(\d+)/);
      if (found) done(Number(found[1]));
    });
    server.once('exit', code => fail(new Error(`the server exited with ${code}`)));
  });
});

afterAll(() => {
  server?.kill();
  rmSync(dir, { recursive: true, force: true });
});

// `fetch` tidies an address before sending it; this sends it as written.
const statusOf = path =>
  new Promise((done, fail) => {
    request({ host: '127.0.0.1', port, path, agent: false }, res => {
      res.resume();
      done(res.statusCode);
    })
      .on('error', fail)
      .end();
  });

it.each(['/%ff', '/%', '/SEED.html%E0%A4', '//', '//:x/'])(
  'answers %s with 400 and keeps running',
  async path => {
    expect(await statusOf(path)).toBe(400);
    expect(await statusOf('/SEED.html')).toBe(200);
  }
);

it('still answers ordinary addresses', async () => {
  expect(await statusOf('/')).toBe(302);
  expect(await statusOf('/index.html?book=%ff')).toBe(200);
  expect(await statusOf('/a%20missing%20file')).toBe(404);
});
