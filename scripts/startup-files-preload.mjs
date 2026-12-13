// Preload for `record-startup-files.mjs`: notes every file the process loads
// below STARTUP_FILES_ROOT and writes them, '/' separated and relative, to
// STARTUP_FILES_OUT when the process exits.
import { realpathSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Loaded URLs name real paths; a root behind a symlink (macOS /var) must too.
const root = realpathSync(process.env.STARTUP_FILES_ROOT ?? ".");
const out = process.env.STARTUP_FILES_OUT ?? "";
const loaded = new Set();

registerHooks({
  load(url, context, next) {
    if (url.startsWith("file:")) {
      const relative = path.relative(root, fileURLToPath(url));
      if (relative && !relative.startsWith("..") && !path.isAbsolute(relative)) {
        loaded.add(relative.split(path.sep).join("/"));
      }
    }
    return next(url, context);
  }
});

process.on("exit", () => {
  writeFileSync(out, [...loaded].join("\n") + "\n");
});
