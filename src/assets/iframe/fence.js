// The outer of the transform engine's two frames (src/lib/infrastructure/
// transform-engine.ts). A page can't be stopped by its own policy from going to
// another address, but the page holding its frame can stop it. This one holds
// the frame that runs a book's scripts, and runs nothing of the book's.
window.addEventListener(
  'message',
  event => {
    if (event.source !== window.parent) return;
    const [port] = event.ports;
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style.cssText = 'display:block;border:0;width:100%;height:100%';
    let loaded = false;
    frame.addEventListener('load', () => {
      if (loaded) {
        // Only a script in the frame can have replaced its page.
        window.parent.postMessage({ type: 'LEFT' }, '*');
        return;
      }
      loaded = true;
      // No book code has run in the frame yet, so its own page is listening.
      frame.contentWindow.postMessage({ type: 'CONNECT' }, '*', [port]);
    });
    frame.srcdoc = event.data.page;
    document.body.append(frame);
  },
  { once: true }
);
