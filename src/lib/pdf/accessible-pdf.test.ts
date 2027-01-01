import { afterEach, describe, expect, it, vi } from 'vitest';
import { BOOK_FRAME_PATH, isBookServingAvailable } from '../book-server/book-server.js';
import { startFrame } from './accessible-pdf.js';

vi.mock('../book-server/book-server.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../book-server/book-server.js')>()),
  isBookServingAvailable: vi.fn(),
}));

/** A frame kept out of the page, where it would load: `arrive` stands in for that. */
function testFrame() {
  const frame = document.createElement('iframe');
  const append = vi.spyOn(document.body, 'appendChild').mockImplementation(node => node);
  const arrive = (url: string) => {
    Object.defineProperty(frame, 'contentDocument', { value: { URL: url }, configurable: true });
    frame.dispatchEvent(new Event('load'));
  };
  return { frame, append, arrive };
}

describe('startFrame', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("waits for the worker's page, so the frame can load files offline", async () => {
    vi.mocked(isBookServingAvailable).mockReturnValue(true);
    const { frame, append, arrive } = testFrame();
    let started = false;
    const starting = startFrame(frame).then(() => (started = true));
    expect(new URL(frame.src).pathname).toBe(BOOK_FRAME_PATH);

    arrive('about:blank');
    await Promise.resolve();
    expect(started).toBe(false);

    arrive(frame.src);
    await starting;
    expect(append).toHaveBeenCalledWith(frame);
  });

  it('starts at about:blank without a worker', async () => {
    vi.mocked(isBookServingAvailable).mockReturnValue(false);
    const { frame, append } = testFrame();
    await startFrame(frame);
    expect(frame.src).toBe('');
    expect(append).toHaveBeenCalledWith(frame);
  });
});
