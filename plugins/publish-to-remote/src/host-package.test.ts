// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { requestPackage } from './host-package.js';

function reply(data: unknown, origin = window.origin) {
  window.dispatchEvent(new MessageEvent('message', { data, origin }));
}

describe('requestPackage', () => {
  it('posts a package request and resolves with the filename the host names', async () => {
    const target = { postMessage: vi.fn() } as unknown as Window;
    const pending = requestPackage(target);
    const [message] = vi.mocked(target.postMessage).mock.calls[0] as [
      { type: string; requestId: string },
    ];
    expect(message.type).toBe('package');
    // Another request's answer and a foreign origin are ignored.
    reply({ type: 'packaged', requestId: 'other', filename: 'nope.epub' });
    reply(
      { type: 'packaged', requestId: message.requestId, filename: 'evil.epub' },
      'https://elsewhere.example',
    );
    reply({
      type: 'packaged',
      requestId: message.requestId,
      filename: 'book.epub',
    });
    await expect(pending).resolves.toBe('book.epub');
  });

  it('rejects with the reason the host gives', async () => {
    const target = { postMessage: vi.fn() } as unknown as Window;
    const pending = requestPackage(target);
    const [message] = vi.mocked(target.postMessage).mock.calls[0] as [
      { requestId: string },
    ];
    reply({
      type: 'packaged',
      requestId: message.requestId,
      error: 'read-only',
    });
    await expect(pending).rejects.toThrow('read-only');
  });
});
