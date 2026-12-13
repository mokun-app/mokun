/**
 * Scaffold fingerprint plane: bootstrap stubs are disposable placeholders.
 * Creating over them is intentional overwrite — not the same class as
 * clobbering real content. Keep stub bytes identical to the writer.
 */

import { readFile, unlink } from "node:fs/promises";
import path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Canonical vanilla-web bootstrap stubs (single source for writer + fingerprint). */
export const VANILLA_WEB_STUBS: Readonly<Record<string, string>> = {
  "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>App</title>
    <link rel="stylesheet" href="css/styles.css" />
  </head>
  <body>
    <main id="app"></main>
    <script type="module" src="js/main.js"></script>
  </body>
</html>
`,
  "css/styles.css": `:root { color-scheme: light dark; }
body { font-family: system-ui, sans-serif; margin: 0; padding: 2rem; }
`,
  "js/main.js": `const root = document.getElementById("app");
if (root) root.textContent = "App ready";
`
};

export function normalizeScaffoldContent(content: string): string {
  return content.replace(/\r\n/g, "\n").trim();
}

export function isBootstrapStubContent(relPath: string, content: string): boolean {
  const normalizedPath = relPath.replace(/^\.\//, "").replace(/\\/g, "/");
  const stub = VANILLA_WEB_STUBS[normalizedPath];
  if (!stub) return false;
  return normalizeScaffoldContent(content) === normalizeScaffoldContent(stub);
}

export function isVanillaWebStubPath(relPath: string): boolean {
  const normalizedPath = relPath.replace(/^\.\//, "").replace(/\\/g, "/");
  return Object.prototype.hasOwnProperty.call(VANILLA_WEB_STUBS, normalizedPath);
}

/** True when the on-disk file still matches a known bootstrap stub. */
export async function isBootstrapStubFile(
  workspaceRoot: string,
  relPath: string
): Promise<boolean> {
  if (!isVanillaWebStubPath(relPath)) return false;
  try {
    const abs = path.join(workspaceRoot, relPath);
    const content = await readFile(abs, "utf8");
    return isBootstrapStubContent(relPath, content);
  } catch (error) {
    noteSuppressedError("scaffold-fingerprint.isBootstrapStubFile", error, "probe");
    return false;
  }
}

/**
 * When `css/main.css` is written, delete leftover bootstrap `css/styles.css`
 * only if it still matches the stub fingerprint. Returns the removed path or null.
 */
export async function removeOrphanBootstrapStylesheetIfStub(
  workspaceRoot: string
): Promise<string | null> {
  const orphan = "css/styles.css";
  if (!(await isBootstrapStubFile(workspaceRoot, orphan))) return null;
  try {
    await unlink(path.join(workspaceRoot, orphan));
    return orphan;
  } catch (error) {
    noteSuppressedError(
      "scaffold-fingerprint.removeOrphanBootstrapStylesheetIfStub",
      error,
      "best-effort"
    );

    return null;
  }
}
