import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { checkStandaloneHtmlPolicy } from "./standalone-html-policy.js";
import { makeTempDir } from "@mokun/core/test-support";

async function withHtml(html: string, run: (root: string) => Promise<void>): Promise<void> {
  const root = await makeTempDir("mokun-standalone-policy-");
  await writeFile(path.join(root, "game.html"), html, "utf8");
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

describe("standalone-html-policy", () => {
  it("fails standalone HTML when local-file hazards require a server", async () => {
    await withHtml(
      `<!doctype html><html><body><script>fetch("level.json").then(r => r.json())</script></body></html>`,
      async (root) => {
        const raw = await checkStandaloneHtmlPolicy({
          workspaceRoot: root,
          changedFiles: ["game.html"]
        });
        const result = JSON.parse(raw) as { success?: boolean; summary?: string };
        expect(result.success).toBe(false);
        expect(result.summary).toContain("failed");
      }
    );
  });

  it("allows CDN resources for ordinary standalone HTML", async () => {
    await withHtml(
      `<!doctype html><html><body><script src="https://cdn.example/three.js"></script><script>window.ok = true</script></body></html>`,
      async (root) => {
        const raw = await checkStandaloneHtmlPolicy({
          workspaceRoot: root,
          changedFiles: ["game.html"]
        });
        const result = JSON.parse(raw) as { success?: boolean };
        expect(result.success).toBe(true);
      }
    );
  });
});
