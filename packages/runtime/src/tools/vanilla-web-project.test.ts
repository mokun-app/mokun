import { rm, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { isVanillaStaticWebWorkspace, listHtmlLinkedScripts } from "./vanilla-web-project.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("vanilla-web-project", () => {
  it("treats HTML + local scripts without Node app deps as vanilla static", async () => {
    const root = await makeTempDir("mokun-vanilla-");
    try {
      await writeFile(
        path.join(root, "index.html"),
        `<!doctype html><html><body><canvas></canvas><script src="js/main.js"></script></body></html>`,
        "utf8"
      );
      await mkdir(path.join(root, "js"));
      await writeFile(path.join(root, "js/main.js"), "console.log(1);\n", "utf8");
      await writeFile(
        path.join(root, "package.json"),
        JSON.stringify({ name: "demo", private: true, scripts: { test: "echo ok" } }),
        "utf8"
      );

      expect(await isVanillaStaticWebWorkspace(root)).toBe(true);
      const linked = await listHtmlLinkedScripts(root);
      expect(linked?.scripts).toEqual(["js/main.js"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("resolves site-root /js/app.js against the workspace HTML/js tree", async () => {
    const root = await makeTempDir("mokun-vanilla-root-src-");
    try {
      await mkdir(path.join(root, "js"));
      await writeFile(
        path.join(root, "index.html"),
        `<!doctype html><html><body><script src="/js/app.js"></script></body></html>`,
        "utf8"
      );
      await writeFile(
        path.join(root, "js/app.js"),
        `import { clone } from "./deep-clone.js";\n`,
        "utf8"
      );
      await writeFile(
        path.join(root, "js/deep-clone.js"),
        `export function clone(v) { return v; }\n`,
        "utf8"
      );

      const linked = await listHtmlLinkedScripts(root);
      expect(linked?.scripts).toEqual(["js/app.js"]);
      expect(linked?.scripts.some((s) => s.includes("../"))).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("treats markup-only HTML under artifacts/ as vanilla static", async () => {
    const root = await makeTempDir("mokun-vanilla-markup-");
    try {
      await mkdir(path.join(root, "artifacts/kits"), { recursive: true });
      await writeFile(
        path.join(root, "artifacts/kits/snapshot.html"),
        "<!doctype html><html><body><table><tr><td>a</td></tr></table></body></html>\n",
        "utf8"
      );
      await writeFile(
        path.join(root, "package.json"),
        JSON.stringify({ private: true, type: "commonjs" }),
        "utf8"
      );
      expect(
        await isVanillaStaticWebWorkspace(root, {
          htmlHints: ["artifacts/kits/snapshot.html"]
        })
      ).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
