import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { viteSingleFile } from "vite-plugin-singlefile";

export default defineConfig(() => {
  return {
    // Distributed as a self-contained .html (no CDN at runtime), built from
    // plugin.html.
    plugins: [svelte(), viteSingleFile()],
    server: {
      hmr: true,
      port: 5176,
    },
    build: {
      target: "es2022",
      outDir: "dist",
      sourcemap: false,
      rollupOptions: {
        input: "plugin.html",
      },
    },
    optimizeDeps: {
      esbuildOptions: { target: "es2022" },
    },
  };
});
