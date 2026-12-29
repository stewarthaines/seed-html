/**
 * A server on another origin, for tests of what a book's script can reach. It
 * keeps what arrives over HTTP and UDP; `GET /arrived` returns it.
 */
import dgram from 'node:dgram';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { TestProject } from 'vitest/node';

export default async function setup(project: TestProject): Promise<() => void> {
  const arrived: string[] = [];
  const server = http.createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    if (request.url === '/arrived') {
      response.end(JSON.stringify(arrived));
      return;
    }
    arrived.push(request.url ?? '');
    // "No content" leaves the page that asked in place, so nothing shows.
    response.statusCode = request.url?.startsWith('/quiet') ? 204 : 200;
    response.end('outside');
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));

  const udp = dgram.createSocket('udp4');
  udp.on('message', () => arrived.push('udp'));
  await new Promise<void>(resolve => udp.bind(0, '127.0.0.1', resolve));

  project.provide('outside', {
    http: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stun: `stun:127.0.0.1:${udp.address().port}`,
  });
  return () => {
    server.closeAllConnections();
    server.close();
    udp.close();
  };
}

declare module 'vitest' {
  export interface ProvidedContext {
    outside: { http: string; stun: string };
  }
}
