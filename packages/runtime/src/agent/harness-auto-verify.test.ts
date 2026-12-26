import { describe, expect, it, beforeEach } from "vitest";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDirSync, makeTempDir } from "@mokun/core/test-support";
import { createQaGateState } from "./qa-gate.js";
import { presentChangedFiles, runHarnessAutoVerification } from "./harness-auto-verify.js";
import { formatAutoVerifyReport } from "./harness-auto-verify-report.js";

describe("harness-auto-verify", () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = await makeTempDir("mokun-auto-verify-");
    await mkdir(path.join(tmpDir, "js"), { recursive: true });
  });

  it("auto-runs integration checks at milestone 2 for vanilla web work", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!DOCTYPE html><html><body>
<script src="js/particles.js"></script>
<script src="js/ui.js"></script>
<script src="js/main.js"></script>
</body></html>`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/particles.js"),
      `const Particles = (() => {
  function draw() {}
  return { draw };
})();`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/ui.js"),
      `const UI = (() => {
  function init() {}
  function registerCallbacks() {}
  return { init, registerCallbacks };
})();`,
      "utf8"
    );
    await writeFile(
      path.join(tmpDir, "js/main.js"),
      `UI.registerCallbacks();
Particles.render(ctx);`,
      "utf8"
    );

    const state = createQaGateState();
    const report = await runHarnessAutoVerification({
      workspaceRoot: tmpDir,
      changedFiles: ["index.html", "js/particles.js", "js/ui.js", "js/main.js"],
      state,
      milestone: 2,
      registryToolNames: ["workspace_integration_check", "workspace_browser_verify"]
    });

    const integration = report.results.find((r) => r.check === "workspace_integration_check");
    expect(integration).toBeDefined();
    expect(integration?.success).toBe(false);
    expect(report.allPassed).toBe(false);
    expect(report.message).toContain("AUTO VERIFY");
    expect(report.message).toContain("FAIL");
  });

  it("formats compact output for local model context", () => {
    const message = formatAutoVerifyReport({
      milestone: 2,
      allPassed: false,
      message: "",
      results: [
        {
          check: "workspace_integration_check",
          success: false,
          summary: "Integration check failed: 1 error(s).",
          findings: [
            {
              message: "UI.init() is exported but never called from the HTML entry script",
              file: "js/main.js"
            }
          ]
        }
      ]
    });
    expect(message).toContain("workspace_integration_check: FAIL");
    expect(message).toContain("UI.init()");
    expect(message).toContain("Primary failure: workspace_integration_check");
    expect(message).not.toMatch(/\bfix\b/iu);
    expect(message).not.toContain("[REPAIR PACKET — FOLLOW EXACTLY]");
  });

  it("keeps a passing history report evidence-only", () => {
    const message = formatAutoVerifyReport({
      milestone: "post_write",
      allPassed: true,
      message: "",
      results: [
        {
          check: "workspace_standalone_html_policy",
          success: true,
          summary: "ok",
          findings: []
        }
      ]
    });
    expect(message).toContain("harness verification is complete");
    expect(message).not.toMatch(/(?:^|\n|[.!?]\s+)\s*(?:fix|run|call|finish|do not)\b/imu);
  });

  it("fails final verification for single-file HTML runtime errors", async () => {
    await writeFile(
      path.join(tmpDir, "game.html"),
      `<!doctype html><html><body><canvas id="game"></canvas>
<script>
const ARENA_SIZE = 40;
const HALF_ARENA = ARENA / 2;
requestAnimationFrame(() => {});
</script>
</body></html>`,
      "utf8"
    );

    const state = createQaGateState();
    const report = await runHarnessAutoVerification({
      workspaceRoot: tmpDir,
      changedFiles: ["game.html"],
      state,
      milestone: "final",
      registryToolNames: ["workspace_browser_verify"]
    });

    const behavioral = report.results.find((r) => r.check === "behavioral_verify");
    expect(behavioral).toBeDefined();
    expect(behavioral?.success).toBe(false);
    expect(report.allPassed).toBe(false);
    expect(report.message).toContain("behavioral_verify: FAIL");
    expect(behavioral?.findings.some((finding) => finding.message.includes("Console error"))).toBe(
      true
    );
    expect(report.repairPacket?.failures[0]?.forbidden_actions).toContain(
      "claim completion or verification"
    );
  }, 15_000);

  it("runs the standalone HTML policy when the check is declared", async () => {
    await writeFile(
      path.join(tmpDir, "game.html"),
      `<!doctype html><html><body><script type="module">import "./game.js";</script></body></html>`,
      "utf8"
    );

    const state = createQaGateState();
    const report = await runHarnessAutoVerification({
      workspaceRoot: tmpDir,
      changedFiles: ["game.html"],
      state,
      milestone: "post_write",
      registryToolNames: ["workspace_browser_verify"],
      // Declared (slice acceptance / explicit list) — never read from user text.
      explicitChecks: ["workspace_standalone_html_policy"]
    });

    const standalone = report.results.find((r) => r.check === "workspace_standalone_html_policy");
    expect(standalone).toBeDefined();
    expect(standalone?.success).toBe(false);
    expect(report.message).toContain("workspace_standalone_html_policy: FAIL");
  });

  it("never plans the standalone HTML policy without a declaration", async () => {
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!doctype html><html><body><script type="module" src="/src/main.ts"></script></body></html>`,
      "utf8"
    );
    const report = await runHarnessAutoVerification({
      workspaceRoot: tmpDir,
      changedFiles: ["index.html"],
      state: createQaGateState(),
      milestone: "post_write",
      registryToolNames: ["workspace_browser_verify"]
    });
    expect(report.results.some((r) => r.check === "workspace_standalone_html_policy")).toBe(false);
  });
});

describe("auto verify of a page written into a grant (project library)", () => {
  it("checks the library page in its own folder instead of failing on a missing index.html", async () => {
    const project = makeTempDirSync("mokun-auto-verify-library-");
    const sessionRoot = path.join(project, "chats", "sess-1");
    await mkdir(path.join(sessionRoot, "artifacts"), { recursive: true });
    const page = path.join(project, "library", "q2", "q2.html");
    await mkdir(path.dirname(page), { recursive: true });
    await writeFile(
      page,
      "<!DOCTYPE html><html><head><title>Q2</title></head><body><h1>Q2</h1><script>document.body.dataset.ok = '1';</script></body></html>"
    );

    const report = await runHarnessAutoVerification({
      workspaceRoot: sessionRoot,
      changedFiles: [page],
      state: createQaGateState(),
      milestone: "final",
      registryToolNames: [
        "workspace_browser_verify",
        "workspace_web_smoke",
        "workspace_integration_check"
      ]
    });

    const smoke = report.results.find((r) => r.check === "workspace_web_smoke");
    expect(smoke).toBeDefined();
    expect(String(smoke?.summary ?? "")).not.toContain("No index.html");
    expect(smoke?.success).toBe(true);
  }, 60_000);
});

describe("auto verify of a served source", () => {
  it("reports a template of a project with a manifest as not checked, never as a failure", async () => {
    const root = makeTempDirSync("mokun-served-verify-");
    await mkdir(path.join(root, "templates/app"), { recursive: true });
    await writeFile(path.join(root, "package.json"), "{}\n", "utf8");
    await writeFile(
      path.join(root, "templates/app/page.html"),
      "<!doctype html><body>{% for row in rows %}<p>{{ row }}</p>{% endfor %}<script>const n = {{ n }};</script></body>\n",
      "utf8"
    );
    const report = await runHarnessAutoVerification({
      workspaceRoot: root,
      changedFiles: ["templates/app/page.html"],
      state: createQaGateState(),
      milestone: "post_write",
      registryToolNames: ["workspace_web_smoke", "workspace_browser_verify"],
      actClass: "bug_report",
      devServerUrls: ["http://localhost:5173"]
    });
    expect(report.allPassed).toBe(true);
    expect(report.results.some((r) => !r.skipped && /web_smoke|behavioral/.test(r.check))).toBe(
      false
    );
    const note = report.results.find((r) => r.notChecked);
    expect(note?.skipped).toBe(true);
    expect(note?.notChecked?.[0]?.check).toBe("templates/app/page.html");
    expect(note?.notChecked?.[0]?.reason).toContain("http://localhost:5173");
    expect(report.message).toContain("NOT CHECKED");
    expect(report.message).not.toContain("FAIL");
  });

  it("still smokes a page of a project without a manifest", async () => {
    const root = makeTempDirSync("mokun-static-verify-");
    await mkdir(path.join(root, "game"), { recursive: true });
    await writeFile(
      path.join(root, "game/index.html"),
      "<!doctype html><body><script>const n = 1;</script></body>\n",
      "utf8"
    );
    const report = await runHarnessAutoVerification({
      workspaceRoot: root,
      changedFiles: ["game/index.html"],
      state: createQaGateState(),
      milestone: "post_write",
      registryToolNames: ["workspace_web_smoke"]
    });
    expect(report.results.some((r) => r.check === "workspace_web_smoke" && !r.skipped)).toBe(true);
    expect(report.results.some((r) => r.notChecked)).toBe(false);
  }, 15_000);
});

describe("presentChangedFiles", () => {
  it("drops paths the run deleted after writing them (night eval 2026-10-03)", async () => {
    const root = makeTempDirSync("mokun-present-changed-");
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, "src", "inventory.js"), "module.exports = {};\n");
    expect(presentChangedFiles(root, ["src/inventory.js", "test-fix.js"])).toEqual([
      "src/inventory.js"
    ]);
  });

  it("drops scratch under .mokun/tmp/: it is no project source", async () => {
    const root = makeTempDirSync("mokun-present-scratch-");
    await mkdir(path.join(root, ".mokun", "tmp", "repro"), { recursive: true });
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(path.join(root, ".mokun", "tmp", "repro", "check.py"), "print(1)\n");
    await writeFile(path.join(root, "src", "app.py"), "x = 1\n");
    expect(presentChangedFiles(root, [".mokun/tmp/repro/check.py", "src/app.py"])).toEqual([
      "src/app.py"
    ]);
  });
});
