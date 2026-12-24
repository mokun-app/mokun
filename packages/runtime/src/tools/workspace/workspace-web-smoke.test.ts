import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { workspaceWebSmoke } from "./workspace-web-smoke.js";
import { makeTempDir } from "@mokun/core/test-support";

describe("workspaceWebSmoke", () => {
  it("uses a changed HTML path when there is no index.html", async () => {
    const root = await makeTempDir("mokun-web-smoke-");
    await writeFile(
      path.join(root, "game.html"),
      "<!doctype html><html><body><h1>Game</h1><script>window.ok = true;</script></body></html>",
      "utf8"
    );

    try {
      const raw = await workspaceWebSmoke({ workspaceRoot: root, paths: ["game.html"] });
      const result = JSON.parse(raw) as { html_path?: string; summary?: string };

      expect(result.html_path).toBe("game.html");
      expect(result.summary).not.toContain("No index.html");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("passes a static page without scripts (night eval 2026-10-03: blocked a correct run)", async () => {
    const root = await makeTempDir("mokun-web-smoke-static-");
    await writeFile(
      path.join(root, "index.html"),
      "<!doctype html><html><head><title>Scratch Page</title></head><body><p>Hello scratch</p></body></html>",
      "utf8"
    );

    try {
      const raw = await workspaceWebSmoke({ workspaceRoot: root });
      const result = JSON.parse(raw) as { success?: boolean; script_count?: number };
      expect(result.script_count).toBe(0);
      expect(result.success).toBe(true);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("fails node-syntax when a linked ESM import has a SyntaxError (T3)", async () => {
    const root = await makeTempDir("mokun-web-smoke-esm-");
    await writeFile(
      path.join(root, "index.html"),
      '<!doctype html><html><body><script type="module" src="./main.js"></script></body></html>',
      "utf8"
    );
    await writeFile(
      path.join(root, "main.js"),
      'import { boot } from "./boot.js";\nboot();\n',
      "utf8"
    );
    await writeFile(
      path.join(root, "boot.js"),
      "this is not javascript !!!\nexport function boot() {}\n",
      "utf8"
    );

    try {
      const raw = await workspaceWebSmoke({ workspaceRoot: root });
      const result = JSON.parse(raw) as {
        success?: boolean;
        script_count?: number;
        checks?: Array<{ check: string; success: boolean }>;
      };
      expect(result.success).toBe(false);
      expect(result.script_count).toBeGreaterThanOrEqual(2);
      expect(result.checks?.some((c) => c.check === "node-syntax" && c.success === false)).toBe(
        true
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
