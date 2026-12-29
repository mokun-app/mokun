import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

const { HUNG_BUDGET_MS } = vi.hoisted(() => ({ HUNG_BUDGET_MS: 2_500 }));

vi.mock("./browser-verify/playwright.js", async (original) => {
  const real = await original<typeof import("./browser-verify/playwright.js")>();
  return {
    ...real,
    overallVerifyBudgetMs: (options: Parameters<typeof real.overallVerifyBudgetMs>[0]) =>
      options.colorScheme === "dark" ? HUNG_BUDGET_MS : real.overallVerifyBudgetMs(options)
  };
});

const { loadPlaywrightModule } = await import("./browser-verify/playwright.js");
const { disposeAllWarmBrowsers } = await import("./browser-verify/warm-session.js");
const { workspaceBrowserVerifyFromArgs } = await import("./workspace/workspace-browser-verify.js");

afterAll(() => disposeAllWarmBrowsers());

function workspaceWith(pages: Record<string, string>): string {
  const root = makeTempDirSync("verify-side-by-side-");
  mkdirSync(path.join(root, "pages"), { recursive: true });
  for (const [name, body] of Object.entries(pages)) {
    writeFileSync(path.join(root, "pages", name), `<!doctype html><title>${name}</title>${body}`);
  }
  return root;
}

const verify = async (root: string, args: Record<string, unknown>) =>
  JSON.parse(await workspaceBrowserVerifyFromArgs(root, args, { visionAvailable: false })) as {
    success: boolean;
    summary?: string;
    screenshot_path?: string;
  };

describe.skipIf(process.env.MOKUN_SKIP_BROWSER_TESTS === "1")("page checks side by side", () => {
  it("keep their storage and their pictures apart", async () => {
    if (!(await loadPlaywrightModule())) return;
    const root = workspaceWith({ "count.html": "<button>Add</button>" });
    const results = await Promise.all(
      [1, 2, 3, 4].map((n) =>
        verify(root, {
          html_path: "pages/count.html",
          screenshot: true,
          seed_evaluate: [
            `(localStorage.setItem("seen", (localStorage.getItem("seen") ?? "") + "${n}"), true)`
          ],
          evaluate: [`localStorage.getItem("seen") === "${n}"`]
        })
      )
    );
    expect(results.map((result) => result.success)).toEqual([true, true, true, true]);
    expect(new Set(results.map((result) => result.screenshot_path)).size).toBe(4);
  }, 60_000);

  it("outlive a neighbour whose page never comes back", async () => {
    if (!(await loadPlaywrightModule())) return;
    const root = workspaceWith({
      "hangs.html": "<script>setTimeout(() => { for (;;); }, 50)</script>",
      "fine.html": "<p>Ready</p>"
    });
    const [hung, fine] = await Promise.all([
      // The dark scheme only marks this run for the short budget above.
      verify(root, { html_path: "pages/hangs.html", color_scheme: "dark" }),
      verify(root, {
        html_path: "pages/fine.html",
        wait_after_load_ms: HUNG_BUDGET_MS + 1_500,
        evaluate: ["document.querySelector('p').textContent === 'Ready'"]
      })
    ]);
    expect(hung.success).toBe(false);
    expect(fine.success, JSON.stringify(fine)).toBe(true);
  }, 60_000);
});
