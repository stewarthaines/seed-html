import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';
import PluginPanel from '$lib/components/plugins/PluginPanel.svelte';

/** A panel that is 40px tall the first time it loads and 90px after a reload. */
const PANEL = `<!doctype html><style>body { margin: 0 }</style><div id="box"></div><script>
  const again = sessionStorage.panelReload;
  sessionStorage.panelReload = 'yes';
  document.getElementById('box').style.height = again ? '90px' : '40px';
  parent.postMessage({ type: 'plugin-ready' }, '*');
</script>`;

let panel: ReturnType<typeof mount> | undefined;
afterEach(async () => {
  if (panel) await unmount(panel);
  sessionStorage.removeItem('panelReload');
});

describe('PluginPanel', () => {
  it('fits a plugin that reloads itself', async () => {
    const pluginUrl = URL.createObjectURL(new Blob([PANEL], { type: 'text/html' }));
    panel = mount(PluginPanel, {
      target: document.body,
      props: { pluginUrl, projectId: 'p', title: 'Panel' },
    });
    const frame = await vi.waitFor(() => {
      const found = document.querySelector('iframe');
      if (!found) throw new Error('no frame yet');
      return found;
    });
    const height = () => Math.round(frame.getBoundingClientRect().height);
    await vi.waitFor(() => expect(height()).toBeLessThan(60));
    frame.contentWindow!.location.reload();
    await vi.waitFor(() => expect(height()).toBeGreaterThanOrEqual(90));
  });
});
