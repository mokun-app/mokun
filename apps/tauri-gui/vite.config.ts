import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const runtimeBrowserProtocol = fileURLToPath(
  new URL("../../packages/runtime/src/ipc/browser.ts", import.meta.url)
);
const runtimeWhiteboardEditor = fileURLToPath(
  new URL("../../packages/runtime/src/whiteboard-editor/index.ts", import.meta.url)
);
const runtimeDesignPreviewAgent = fileURLToPath(
  new URL("../../packages/runtime/src/design-preview-agent/index.ts", import.meta.url)
);
const appSource = fileURLToPath(new URL("./src", import.meta.url));

// Tauri expects static frontend assets (no SSR). Keep this a normal
// browser-runnable SPA so most behavior is testable without a native window.
// Dev port is fixed with strictPort; src-tauri is excluded from file watching.
export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@mokun/runtime/ipc/browser": runtimeBrowserProtocol,
      "@mokun/runtime/whiteboard-editor": runtimeWhiteboardEditor,
      "@mokun/runtime/design-preview-agent": runtimeDesignPreviewAgent,
      "@": path.resolve(appSource)
    }
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"]
    }
  },
  build: {
    outDir: "dist",
    target: "es2022"
  }
});
