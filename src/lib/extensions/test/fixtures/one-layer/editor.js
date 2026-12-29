// The smallest editor that uses every message: it shows the first layer's
// picture and moves it 10 px to the right.
// It runs in the frame, as an extension's own script does.
/** @param {MessagePort} port */
function startEditor(port) {
  let page = 0;
  let text = '';
  document.body.innerHTML =
    '<p id="text"></p><img id="picture" alt=""><button id="move">Move</button><button id="done">Done</button>';
  /** @type {(id: string) => any} */
  const $ = id => document.getElementById(id);
  port.onmessage = ({ data }) => {
    if (data.type === 'image') {
      $('picture').src = URL.createObjectURL(new Blob([data.bytes], { type: data.mediaType }));
      return;
    }
    page = data.page;
    text = data.text;
    $('text').textContent = text;
    $('text').dataset.page = page;
    document.body.style.background = data.colors.background;
    const wrong = text.split('\n').findIndex(line => line.startsWith('???'));
    if (wrong !== -1) port.postMessage({ type: 'unreadable', page, line: wrong + 1 });
    if (data.images[0]) port.postMessage({ type: 'want-image', href: data.images[0].href });
  };
  $('move').onclick = () => {
    text = text.replace(/ (-?\d+),/, (_, x) => ` ${Number(x) + 10},`);
    $('text').textContent = text;
    port.postMessage({ type: 'change', page, text });
  };
  $('done').onclick = () => port.postMessage({ type: 'done' });
  port.postMessage({ type: 'ready' });
}
