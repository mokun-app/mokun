// Builds dist/: the two pages (connect, manage) and the service worker, next to the files of public/
// (manifest, icons, locales), which Vite copies as they are.
import path from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "dist");
// Readable output keeps the store review simple.
const common = { target: "chrome116", minify: false, outDir };

await build({
  configFile: false,
  root: path.join(root, "src/ui"),
  base: "./",
  publicDir: path.join(root, "public"),
  plugins: [react()],
  logLevel: "warn",
  build: {
    ...common,
    emptyOutDir: true,
    rollupOptions: {
      input: [path.join(root, "src/ui/connect.html"), path.join(root, "src/ui/manage.html")],
      output: {
        entryFileNames: "lib/ui/[name].js",
        chunkFileNames: "lib/ui/shared-[hash].js",
        assetFileNames: "lib/ui/[name].[ext]"
      }
    }
  }
});

await build({
  configFile: false,
  root,
  publicDir: false,
  logLevel: "warn",
  build: {
    ...common,
    emptyOutDir: false,
    lib: {
      entry: path.join(root, "src/background.ts"),
      formats: ["es"],
      fileName: () => "lib/background.js"
    }
  }
});
