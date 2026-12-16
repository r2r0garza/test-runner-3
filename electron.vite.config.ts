import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { resolve } from "node:path";
const root = resolve("apps/desktop/renderer");
export default defineConfig({
  main: {
    define: {
      "process.env.RELAY_BROWSER_CACHE": JSON.stringify(
        process.env.PLAYWRIGHT_BROWSERS_PATH || "",
      ),
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve("apps/desktop/main.ts"),
          browser: resolve("apps/desktop/browser.ts"),
        },
        external: ["node:sqlite"],
      },
    },
  },
  preload: {
    build: {
      rollupOptions: { input: { index: resolve("apps/desktop/preload.ts") } },
    },
  },
  renderer: {
    root,
    resolve: { alias: { "@": root } },
    plugins: [react(), tailwind()],
    build: { rollupOptions: { input: resolve(root, "index.html") } },
  },
});
