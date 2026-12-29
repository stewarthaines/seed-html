/**
 * Starts an extension's own editor (docs/EXTENSIONS.md) inside the fenced frame
 * made by src/lib/infrastructure/fenced-frame.ts. It loads the scripts the app
 * sends, in order, then calls the `startEditor(port)` they define. From there
 * the editor and the app talk over the port, and this script is done.
 */

// WebRTC reaches the network and no policy covers it, so it goes before any of
// the book's code arrives.
for (const name of Object.getOwnPropertyNames(window)) {
  if (/RTC/.test(name)) delete window[name];
}
if ('RTCPeerConnection' in window) throw new Error('WebRTC could not be removed');

/** @param {{ name: string, text: string }} script */
function loadScript({ name, text }) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve(URL.revokeObjectURL(url));
    script.onerror = () => reject(new Error(`${name} could not be loaded`));
    document.head.append(script);
  });
}

window.addEventListener(
  'message',
  event => {
    const [port] = event.ports;
    port.onmessage = async ({ data }) => {
      port.onmessage = null;
      for (const text of data.styles) {
        const style = document.createElement('style');
        style.textContent = text;
        document.head.append(style);
      }
      try {
        for (const script of data.scripts) await loadScript(script);
        window.startEditor(port);
      } catch (error) {
        port.postMessage({ type: 'failed', message: String(error) });
      }
    };
  },
  { once: true }
);
