/**
 * A frame that runs a book's code fenced off from the app (process/SCRIPT_EXPOSURE.md).
 *
 * The sandbox gives it an origin of its own, so its code reaches neither storage
 * nor the page. Its policy blocks requests. An outer frame stops the inner one
 * going to another address (src/assets/iframe/fence.js), and `script`, which
 * runs before any of the book's code, must remove WebRTC. What is left is
 * WebKit's `preconnect` hint, which can send out a server name a script made up.
 */
import fenceJs from '../../assets/iframe/fence.js?raw';
import { sha256Base64 } from '../utils/sha256.js';

/**
 * What both frames may load. No network, no remote files and no other address
 * for a frame inside. The only inline scripts are the app's own two, by hash
 * (not by nonce, which a script could read from a violation report), so a frame
 * a script makes runs nothing. `eval` and blob URLs the frame makes itself are
 * how the book's code runs.
 */
const framePolicy = (script: string) =>
  [
    "default-src 'none'",
    "frame-src 'none'",
    `script-src 'sha256-${sha256Base64(script)}' 'sha256-${sha256Base64(fenceJs)}' 'unsafe-eval' blob:`,
    "style-src 'unsafe-inline'",
    'img-src data: blob:',
    'font-src data: blob:',
    'media-src data: blob:',
    'connect-src data: blob:',
  ].join('; ');

export interface FencedPage {
  title: string;
  /** The app's own script. It gets the frame's end of the channel in a message. */
  script: string;
  css?: string;
  body?: string;
}

export interface FencedFrame {
  /** The outer frame, for the caller to place; it starts when it is in the page. */
  element: HTMLIFrameElement;
  /** The app's end of the channel. The frame only listens to its own end, so a
   *  page the frame navigates to can neither hear the app nor answer it. */
  port: MessagePort;
  close: () => void;
}

/** Make a fenced frame. `onLeft` runs if a script in it replaces its page. */
export function createFencedFrame(page: FencedPage, onLeft: () => void): FencedFrame {
  const policy = framePolicy(page.script);
  const { port1, port2 } = new MessageChannel();
  const element = document.createElement('iframe');
  element.setAttribute('sandbox', 'allow-scripts');
  element.src = URL.createObjectURL(new Blob([outerDocument(policy)], { type: 'text/html' }));

  const onMessage = (event: MessageEvent) => {
    // Only from the outer frame: a script in the inner one can post here too.
    if (event.source === element.contentWindow && event.data?.type === 'LEFT') onLeft();
  };
  window.addEventListener('message', onMessage);
  element.addEventListener(
    'load',
    () => {
      URL.revokeObjectURL(element.src);
      element.contentWindow?.postMessage({ page: innerDocument(policy, page) }, '*', [port2]);
    },
    { once: true }
  );

  return {
    element,
    port: port1,
    close() {
      port1.close();
      window.removeEventListener('message', onMessage);
      element.remove();
    },
  };
}

/** The page that holds the inner frame and keeps it from leaving. */
function outerDocument(policy: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  <style>html, body { margin: 0; height: 100%; }</style>
</head>
<body>
  <script>${fenceJs}</script>
</body>
</html>`;
}

/** The page that runs the book's code. The hashes cover the exact text between the tags. */
function innerDocument(policy: string, page: FencedPage): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="${policy}">
  <title>${page.title}</title>
  <style>
${page.css ?? ''}
  </style>
</head>
<body>
  ${page.body ?? ''}
  <script>${page.script}</script>
</body>
</html>`;
}
