import { describe, expect, it } from "vitest";

import { requiresBrowserVerificationForDone } from "./harness-check-plan.js";

describe("requiresBrowserVerificationForDone", () => {
  it("defaults optional — disk HTML alone does not demand browser done evidence", () => {
    expect(requiresBrowserVerificationForDone({ actClass: "bounded_act" })).toBe(false);
  });

  it("arms for bug reports, quality pass and slice acceptance — never for wording", () => {
    expect(requiresBrowserVerificationForDone({ actClass: "bug_report" })).toBe(true);
    expect(requiresBrowserVerificationForDone({ qualityPassRequested: true })).toBe(true);
    expect(requiresBrowserVerificationForDone({ sliceRequiresBrowser: true })).toBe(true);
  });
});

describe("hasBrowserSurface", () => {
  it("needs a changed page or a discoverable HTML entry, not just script files", async () => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const { makeTempDir } = await import("@mokun/core/test-support");
    const { hasBrowserSurface } = await import("./verification-router.js");
    const nodeOnly = await makeTempDir("mokun-browser-surface-node-");
    await writeFile(path.join(nodeOnly, "cli.js"), "console.log(1);\n");
    expect(await hasBrowserSurface(nodeOnly, ["cli.js"])).toBe(false);
    expect(await hasBrowserSurface(nodeOnly, ["page.html"])).toBe(true);
    expect(await hasBrowserSurface(nodeOnly, [])).toBe(false);

    const site = await makeTempDir("mokun-browser-surface-site-");
    await mkdir(path.join(site, "public"), { recursive: true });
    await writeFile(path.join(site, "public", "index.html"), "<!doctype html>\n");
    expect(await hasBrowserSurface(site, ["src/app.js"])).toBe(true);
  });
});

describe("sniffVerificationContext browser-shaped checks", () => {
  it("does not plan presentation/vanilla web checks for a CSS change without a page", async () => {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const { makeTempDir } = await import("@mokun/core/test-support");
    const { sniffVerificationContext } = await import("./verification-router.js");
    const { createQaGateState } = await import("./qa-gate.js");
    const root = await makeTempDir("mokun-sniff-no-page-");
    await mkdir(path.join(root, "app"), { recursive: true });
    await writeFile(path.join(root, "app", "globals.css"), "body { margin: 0; }\n");
    const noPage = await sniffVerificationContext({
      workspaceRoot: root,
      changedFiles: ["app/globals.css"],
      registryToolNames: ["workspace_web_smoke", "workspace_browser_verify"],
      state: createQaGateState()
    });
    expect(noPage.needsPresentationWebChecks).toBe(false);
    expect(noPage.needsVanillaWebChecks).toBe(false);

    await writeFile(
      path.join(root, "index.html"),
      '<!doctype html><link rel="stylesheet" href="app/globals.css">\n'
    );
    const withPage = await sniffVerificationContext({
      workspaceRoot: root,
      changedFiles: ["app/globals.css"],
      registryToolNames: ["workspace_web_smoke", "workspace_browser_verify"],
      state: createQaGateState()
    });
    expect(withPage.needsPresentationWebChecks).toBe(true);
  });
});

describe("served sources are never planned as static pages", () => {
  const TEMPLATE =
    "<!doctype html><html><body>{% for item in items %}<p>{{ item }}</p>{% endfor %}\n<script>const rows = {{ rows|tojson }};</script></body></html>\n";
  const registryToolNames = ["workspace_web_smoke", "workspace_browser_verify"];

  async function planFor(
    root: string,
    changedFiles: string[],
    actClass?: "bug_report"
  ): Promise<{ sniffServed: string[]; checks: string[] }> {
    const { sniffVerificationContext } = await import("./verification-router.js");
    const { planHarnessAutoChecks } = await import("./harness-check-plan.js");
    const { createQaGateState } = await import("./qa-gate.js");
    const state = createQaGateState();
    const sniff = await sniffVerificationContext({
      workspaceRoot: root,
      changedFiles,
      registryToolNames,
      state
    });
    const checks = planHarnessAutoChecks({
      milestone: "final",
      sniff,
      state,
      registryToolNames,
      changedFiles,
      workspaceRoot: root,
      ...(actClass ? { actClass } : {})
    });
    return { sniffServed: sniff.servedSources, checks };
  }

  async function project(files: Record<string, string>, manifest: boolean): Promise<string> {
    const { mkdir, writeFile } = await import("node:fs/promises");
    const path = await import("node:path");
    const { makeTempDir } = await import("@mokun/core/test-support");
    const root = await makeTempDir("mokun-served-source-");
    if (manifest) await writeFile(path.join(root, "package.json"), "{}\n");
    for (const [rel, body] of Object.entries(files)) {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
      await writeFile(path.join(root, rel), body);
    }
    return root;
  }

  it("plans no static page check for a template of a project with a manifest, even for a bug report", async () => {
    const root = await project({ "templates/app/page.html": TEMPLATE }, true);
    for (const actClass of [undefined, "bug_report" as const]) {
      const { sniffServed, checks } = await planFor(root, ["templates/app/page.html"], actClass);
      expect(sniffServed).toEqual(["templates/app/page.html"]);
      expect(checks).not.toContain("workspace_web_smoke");
      expect(checks).not.toContain("behavioral_verify");
      expect(checks).not.toContain("workspace_integration_check");
    }
  });

  it("keeps the checks of a page without a manifest", async () => {
    const root = await project({ "game/index.html": TEMPLATE }, false);
    const { sniffServed, checks } = await planFor(root, ["game/index.html"]);
    expect(sniffServed).toEqual([]);
    expect(checks).toContain("workspace_web_smoke");
  });

  it("keeps the checks of a discoverable entry in a project with a manifest", async () => {
    const root = await project(
      { "index.html": '<!doctype html><script src="/src/main.js"></script>\n' },
      true
    );
    const { sniffServed, checks } = await planFor(root, ["index.html"], "bug_report");
    expect(sniffServed).toEqual([]);
    expect(checks).toContain("workspace_web_smoke");
    expect(checks).toContain("behavioral_verify");
  });
});
