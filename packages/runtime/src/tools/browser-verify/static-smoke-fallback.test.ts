import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";

vi.mock("../browser-verify-runner.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../browser-verify-runner.js")>()),
  runBrowserVerify: vi.fn(async () => ({
    success: false,
    playwright_available: false,
    failure_class: "infrastructure",
    error: "Executable doesn't exist",
    console_errors: [],
    evaluate_results: []
  }))
}));

const { workspaceBrowserVerifyFromArgs } = await import("../workspace/workspace-browser-verify.js");

describe("browser verify without a browser", () => {
  it("runs the static web smoke itself and names no other verify tool", async () => {
    const root = await makeTempDir("mokun-static-fallback-");
    await writeFile(
      path.join(root, "index.html"),
      "<!doctype html><html><head><title>Page</title></head><body><p>Hi</p></body></html>",
      "utf8"
    );
    const raw = await workspaceBrowserVerifyFromArgs(root, { html_path: "index.html" });
    const result = JSON.parse(raw) as {
      static_fallback?: { success: boolean };
      next_step?: string;
      summary?: string;
    };
    expect(result.static_fallback?.success).toBe(true);
    expect(result.next_step).toContain("static web smoke ran instead and passed");
    expect(`${result.next_step} ${result.summary}`).not.toMatch(
      /workspace_verify_project|workspace_web_smoke/
    );
  });

  it("reports a failing static smoke as the next thing to fix", async () => {
    const root = await makeTempDir("mokun-static-fallback-fail-");
    await writeFile(
      path.join(root, "index.html"),
      '<!doctype html><html><body><script src="app.js"></script></body></html>',
      "utf8"
    );
    await writeFile(path.join(root, "app.js"), "function (", "utf8");
    const raw = await workspaceBrowserVerifyFromArgs(root, { html_path: "index.html" });
    const result = JSON.parse(raw) as {
      static_fallback?: { success: boolean };
      next_step?: string;
    };
    expect(result.static_fallback?.success).toBe(false);
    expect(result.next_step).toContain("static web smoke ran instead and failed");
  });
});
