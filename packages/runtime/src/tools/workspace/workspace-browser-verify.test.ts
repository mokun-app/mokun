import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { realpathSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { runBrowserVerify } from "../browser-verify-runner.js";
import { loadPlaywrightModule } from "../browser-verify/playwright.js";
import { disposeWarmBrowser } from "../browser-verify/warm-session.js";
import { runBrowserVerifyCore } from "../browser-verify/run-core.js";
import { runWithToolProgress } from "../../display-catalog/tool-progress.js";
import { resetBrowserVerifyLoopTrackers } from "../browser-verify/verify-loop-trackers.js";
import { reportServedFiles, workspaceBrowserVerifyFromArgs } from "./workspace-browser-verify.js";
import {
  runWithHandlerRefusalProbe,
  type HandlerRefusalProbe
} from "../../utils/tool-call-context.js";
import { tryWorkspaceHtmlPathFromFileUrl } from "./workspace-static-serve.js";
import { startStaticServer } from "./workspace-static-server.js";

describe("tryWorkspaceHtmlPathFromFileUrl", () => {
  it("maps workspace file:// HTML URLs to relative html paths", () => {
    const root = "/tmp/mokun-ws";
    expect(tryWorkspaceHtmlPathFromFileUrl(root, `file://${root}/index.html`)).toBe("index.html");
    expect(tryWorkspaceHtmlPathFromFileUrl(root, `file://${root}/game/play.html`)).toBe(
      "game/play.html"
    );
  });

  it("rejects file:// outside the workspace", () => {
    expect(tryWorkspaceHtmlPathFromFileUrl("/tmp/mokun-ws", "file:///etc/passwd")).toBeNull();
    expect(tryWorkspaceHtmlPathFromFileUrl("/tmp/mokun-ws", "http://127.0.0.1/")).toBeNull();
  });
});

describe("workspaceBrowserVerify", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await makeTempDir("mokun-browser-verify-");
    resetBrowserVerifyLoopTrackers();
  });

  afterEach(() => {
    resetBrowserVerifyLoopTrackers();
  });

  it("returns structured JSON with summary and tip", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><canvas id="c"></canvas></body></html>`,
      "utf8"
    );

    const raw = await workspaceBrowserVerifyFromArgs(tmpDir, {
      html_path: "index.html",
      evaluate: ["document.querySelector('#c') !== null"]
    });
    const result = JSON.parse(raw) as {
      summary?: string;
      tip?: string;
      playwright_available?: boolean;
      ephemeral_server?: boolean;
      url_reusable?: boolean;
      warning?: string;
    };

    expect(result.summary).toBeTruthy();
    expect(result.tip).toContain("workspace_browser_verify");
    expect(typeof result.playwright_available).toBe("boolean");
    if (result.ephemeral_server) {
      expect(result.url_reusable).toBe(false);
      expect(result.warning).toContain("stopped");
    }
  }, 15_000);

  it("rewrites workspace file:// URLs to an ephemeral http server", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><canvas id="c"></canvas></body></html>`,
      "utf8"
    );

    const raw = await workspaceBrowserVerifyFromArgs(tmpDir, {
      url: `file://${tmpDir}/index.html`,
      evaluate: ["document.querySelector('#c') !== null"],
      auto_behavioral_recipe: false
    });
    const result = JSON.parse(raw) as {
      success?: boolean;
      ephemeral_server?: boolean;
      url?: string;
      summary?: string;
    };

    expect(result.summary ?? "").not.toMatch(/Scheme 'file:'/i);
    if (result.ephemeral_server) {
      expect(result.url ?? "").toMatch(/^http:\/\/127\.0\.0\.1:\d+\//);
    }
  }, 15_000);

  it("parses evaluate and click args", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><button id="go">Go</button></body></html>`,
      "utf8"
    );

    const playwright = await loadPlaywrightModule();
    if (!playwright) return;

    const raw = await workspaceBrowserVerifyFromArgs(tmpDir, {
      html_path: "index.html",
      evaluate: ["document.querySelector('#go') !== null"],
      click: [{ selector: "#go", wait_after_ms: 100 }]
    });
    const result = JSON.parse(raw) as {
      success?: boolean;
      evaluate_results?: Array<{ success: boolean }>;
      click_results?: Array<{ success: boolean }>;
    };

    if (result.evaluate_results?.length) {
      expect(result.evaluate_results[0]?.success).toBe(true);
    }
  }, 15_000);

  it("does not auto-merge recipe when clicks and evaluate are already provided", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;

    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body>
<canvas id="c" width="64" height="64"></canvas>
<button class="level-card" data-level="0">Start</button>
<div id="hud-lives" hidden>20</div>
<script>
document.querySelector('.level-card').addEventListener('click', () => {
  document.querySelector('#hud-lives').hidden = false;
});
</script>
</body></html>`,
      "utf8"
    );

    const raw = await workspaceBrowserVerifyFromArgs(tmpDir, {
      html_path: "index.html",
      click: [{ selector: ".level-card", wait_after_ms: 100 }],
      evaluate: [
        {
          expression: "document.querySelector('canvas') !== null",
          label: "canvas present"
        }
      ],
      post_click_evaluate: [
        {
          expression: "document.querySelector('#hud-lives')?.hidden === false",
          label: "HUD lives shown"
        }
      ]
    });
    const result = JSON.parse(raw) as {
      success?: boolean;
      auto_merged?: boolean;
      evaluate_results?: Array<{ label?: string; success?: boolean }>;
    };
    if (result.success === undefined && result.auto_merged === undefined) return;
    expect(result.auto_merged).toBe(false);
    expect(result.evaluate_results?.some((r) => r.label === "canvas has drawn content")).toBe(
      false
    );
  }, 20_000);

  it("reports fixation as structured fields after repeated identical assertion failures", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;

    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><p id="x">hi</p></body></html>`,
      "utf8"
    );

    let lastFixating = false;
    let sawFailure = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = await workspaceBrowserVerifyFromArgs(tmpDir, {
        html_path: "index.html",
        auto_behavioral_recipe: false,
        evaluate: [
          {
            expression: "document.querySelector('#missing') !== null",
            label: "missing element"
          }
        ]
      });
      const result = JSON.parse(raw) as {
        success?: boolean;
        verify_loop?: { fixating?: boolean; failure_count_same_signature?: number };
      };
      if (result.success === true) return; // unexpected
      if (typeof result.success !== "boolean") return; // infra skip
      sawFailure = true;
      lastFixating = result.verify_loop?.fixating === true;
    }
    if (!sawFailure) return;
    expect(lastFixating).toBe(true);
  }, 45_000);

  it("keeps the console gate in verify mode when no_console_errors is false", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;

    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><script>}</script></body></html>`,
      "utf8"
    );

    const raw = await workspaceBrowserVerifyFromArgs(tmpDir, {
      html_path: "index.html",
      no_console_errors: false,
      auto_behavioral_recipe: false
    });
    const result = JSON.parse(raw) as {
      success?: boolean;
      console_errors?: string[];
    };
    if (result.success === undefined) return;
    expect(result.success).toBe(false);
    expect((result.console_errors ?? []).length).toBeGreaterThan(0);
  }, 20_000);

  it("auto-merges thin DOM recipe for a button page, not keyboard physics", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;

    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body>
<canvas id="fx" width="64" height="64"></canvas>
<button id="plant">Plant</button>
<p>Garden</p>
<script>
requestAnimationFrame(() => {});
document.getElementById('plant').addEventListener('click', () => {
  document.body.dataset.planted = '1';
});
</script></body></html>`,
      "utf8"
    );

    const raw = await workspaceBrowserVerifyFromArgs(tmpDir, {
      html_path: "index.html",
      screenshot: false
    });
    const result = JSON.parse(raw) as {
      success?: boolean;
      behavioral_complete?: boolean;
      auto_merged?: boolean;
      keyboard_results?: Array<{ key?: string }>;
      click_results?: Array<{ success?: boolean }>;
      evaluate_results?: Array<{ label?: string; success?: boolean }>;
    };
    if (result.success === undefined) return;
    expect(result.success).toBe(true);
    expect(result.auto_merged).toBe(true);
    expect(result.keyboard_results ?? []).toEqual([]);
    expect(result.click_results?.length).toBeGreaterThan(0);
    expect(result.evaluate_results?.some((r) => r.label === "visible text")).toBe(true);
    expect(result.evaluate_results?.some((r) => r.label === "canvas has drawn content")).toBe(
      false
    );
  }, 20_000);
});

describe("reportServedFiles", () => {
  it("names served files as the workspace spells them, absolute for a granted root", async () => {
    const root = await makeTempDir("mokun-served-root-");
    // The static server answers with real paths; a temp root may sit behind a symlink.
    const real = realpathSync(root);
    const served = new Set([path.join(real, "site", "a.html"), path.join(real, "site", "a.js")]);
    const probe: HandlerRefusalProbe = { refused: false };
    runWithHandlerRefusalProbe(probe, () => reportServedFiles(root, false, served));
    expect(probe.openedFiles?.sort()).toEqual(["site/a.html", "site/a.js"]);

    const granted: HandlerRefusalProbe = { refused: false };
    runWithHandlerRefusalProbe(granted, () => reportServedFiles(root, true, served));
    expect(granted.openedFiles?.sort()).toEqual([...served].sort());

    const none: HandlerRefusalProbe = { refused: false };
    runWithHandlerRefusalProbe(none, () => reportServedFiles(root, false, new Set()));
    expect(none.openedFiles).toBeUndefined();
  });
});

describe("runBrowserVerify integration", () => {
  it("evaluates page expressions when Playwright chromium is installed", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;

    let browser: Awaited<ReturnType<typeof playwright.chromium.launch>> | undefined;
    try {
      browser = await playwright.chromium.launch({ headless: true });
    } catch {
      return;
    }
    await browser.close();

    const tmpDir = await makeTempDir("mokun-bv-live-");
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><canvas id="game"></canvas>
<script>window.__MOKUN_TEST__ = true;</script></body></html>`,
      "utf8"
    );

    const server = await startStaticServer(tmpDir);
    const port = server.port;

    try {
      const activities: string[] = [];
      const result = await runWithToolProgress(
        (update) => {
          if (update.activity) activities.push(update.activity);
        },
        () =>
          runBrowserVerify({
            url: `http://127.0.0.1:${port}/index.html`,
            evaluate: [
              { expression: "window.__MOKUN_TEST__ === true", label: "test hook" },
              { expression: "document.querySelector('#game') !== null", label: "canvas" }
            ],
            waitAfterLoadMs: 200
          })
      );
      expect(result.playwright_available).toBe(true);
      expect(result.success).toBe(true);
      expect(result.evaluate_results.every((item) => item.success)).toBe(true);
      // Live rail: each phase of the verify, without the ephemeral port.
      expect(activities).toEqual([
        "Starting browser",
        "Loading page index.html",
        "Running 2 checks on page index.html"
      ]);
    } finally {
      await server.close();
    }
  }, 20_000);

  it("seeds the verify context from shared pane state (storageStateJson + applyState)", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;

    let browser: Awaited<ReturnType<typeof playwright.chromium.launch>> | undefined;
    try {
      browser = await playwright.chromium.launch({ headless: true });
    } catch {
      return;
    }
    await browser.close();

    const tmpDir = await makeTempDir("mokun-bv-state-");
    await writeFile(
      path.join(tmpDir, "index.html"),
      "<!doctype html><html><body>ok</body></html>",
      "utf8"
    );
    const server = await startStaticServer(tmpDir);
    const host = "127.0.0.1";
    try {
      const result = await runBrowserVerify({
        url: `http://${host}:${server.port}/index.html`,
        storageStateJson: JSON.stringify({
          cookies: [
            {
              name: "pane_seed",
              value: "from-state",
              domain: host,
              path: "/",
              expires: -1,
              httpOnly: false,
              secure: false,
              sameSite: "Lax"
            }
          ],
          origins: []
        }),
        applyState: async (context) => {
          await context.addCookies([
            {
              name: "jar_fresh",
              value: "from-jar",
              domain: host,
              path: "/",
              expires: -1,
              httpOnly: false,
              secure: false,
              sameSite: "Lax"
            }
          ]);
        },
        evaluate: [
          { expression: `document.cookie.includes("pane_seed=from-state")`, label: "storage seed" },
          { expression: `document.cookie.includes("jar_fresh=from-jar")`, label: "jar overlay" }
        ],
        waitAfterLoadMs: 200
      });
      expect(result.playwright_available).toBe(true);
      expect(result.success).toBe(true);
      expect(result.evaluate_results.every((item) => item.success)).toBe(true);
    } finally {
      await server.close();
    }
  }, 20_000);

  it("closes the verify context when the run throws (pooled browser keeps no pane state)", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    try {
      await (await playwright.chromium.launch({ headless: true })).close();
    } catch {
      return;
    }
    const failures: Array<Partial<Parameters<typeof runBrowserVerifyCore>[0]>> = [
      {
        applyState: async () => {
          throw new Error("jar unavailable");
        }
      },
      {}
    ];
    for (const [index, failure] of failures.entries()) {
      let pooled: { contexts(): unknown[] } | undefined;
      const warmKey = `ctx-close-${Date.now()}-${index}`;
      try {
        const result = await runBrowserVerifyCore(
          { url: "http://127.0.0.1:9/", warmKey, timeoutMs: 3_000, ...failure },
          (opened) => {
            pooled = opened.browser;
          }
        );
        expect(result.success).toBe(false);
        expect(pooled?.contexts()).toHaveLength(0);
      } finally {
        await disposeWarmBrowser(warmKey);
      }
    }
  }, 30_000);

  it("returns page error stack/location for runtime exceptions", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;

    let browser: Awaited<ReturnType<typeof playwright.chromium.launch>> | undefined;
    try {
      browser = await playwright.chromium.launch({ headless: true });
    } catch {
      return;
    }
    await browser.close();

    const tmpDir = await makeTempDir("mokun-bv-error-");
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body>
<script>
  const missing = undefined;
  missing[0];
</script>
</body></html>`,
      "utf8"
    );

    const server = await startStaticServer(tmpDir);
    const port = server.port;

    try {
      const result = await runBrowserVerify({
        url: `http://127.0.0.1:${port}/index.html`,
        waitAfterLoadMs: 200
      });

      expect(result.success).toBe(false);
      expect(result.page_errors[0]?.message).toContain("Cannot read properties");
      expect(
        Boolean(result.page_errors[0]?.stack) || Boolean(result.page_errors[0]?.location)
      ).toBe(true);
    } finally {
      await server.close();
    }
  }, 20_000);

  it("captures an ASYNC unhandled rejection and surfaces it above warning noise", async () => {
    const playwright = await loadPlaywrightModule();
    if (!playwright) return;
    let browser: Awaited<ReturnType<typeof playwright.chromium.launch>> | undefined;
    try {
      browser = await playwright.chromium.launch({ headless: true });
    } catch {
      return;
    }
    await browser.close();

    const tmpDir = await makeTempDir("mokun-bv-async-");
    // A rejection from async init + a flood of warnings — exactly the shape that
    // made the model chase textures. page.on("pageerror") would MISS the
    // rejection; the injected listener must catch it.
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body><script>
        for (let i=0;i<12;i++) console.warn('WebGL: program not linked');
        (async () => { throw new Error('async boom during init'); })();
      </script></body></html>`,
      "utf8"
    );

    const server = await startStaticServer(tmpDir);
    const port = server.port;
    try {
      const result = await runBrowserVerify({
        url: `http://127.0.0.1:${port}/index.html`,
        waitAfterLoadMs: 400
      });

      // #1: the async crash is captured (would be invisible without injection).
      const errorText = [
        ...result.page_errors.map((e) => e.message),
        ...result.console_errors
      ].join(" | ");
      expect(errorText).toContain("async boom during init");
      // #2: diagnosis leads with the root cause and collapses the 12 warnings.
      expect(result.diagnosis?.root_cause?.message).toContain("async boom");
      expect(result.diagnosis?.collapsed_warnings.some((w) => w.startsWith("12×"))).toBe(true);
    } finally {
      await server.close();
    }
  }, 20_000);
});
