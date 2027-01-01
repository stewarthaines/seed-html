/** BookLocks on the browser's own locks. A frame is a client of its own, as a tab is. */
import { describeBookLocks } from './book-locks-contract.js';
import { BOOK_CHANNEL } from './book-locks.js';

describeBookLocks('the browser’s locks', async () => {
  const frame = document.createElement('iframe');
  document.body.append(frame);
  const tab = frame.contentWindow as Window & typeof globalThis;
  return {
    locks: tab.navigator.locks,
    channel: new tab.BroadcastChannel(BOOK_CHANNEL),
    end: () => frame.remove(),
  };
});
