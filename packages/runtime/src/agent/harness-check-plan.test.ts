import { describe, expect, it } from "vitest";
import { createQaGateState } from "./qa-gate.js";
import {
  isHarnessCheckApplicable,
  planHarnessAutoChecks,
  planHarnessAutoChecksFromEvidence,
  WRITE_GATED_AUTO_CHECKS,
  WRITE_GATED_VERIFIER_WIRE_TOOLS
} from "./harness-check-plan.js";
import {
  CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
  CODE_VERIFIER_REFRESH_TOOLS,
  CODE_VERIFY_PIN_TOOLS
} from "./code-surface-policy.js";
import type { VerificationSniff } from "./verification-router.js";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { sniffVerificationContext } from "./verification-router.js";
import { EvidenceLedger } from "./evidence/evidence-ledger.js";
import { recordVerificationEvidence } from "./evidence/verification-evidence.js";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";

const vanillaSniff: VerificationSniff = {
  changedCodeFiles: ["js/a.js", "js/b.js"],
  changedWebFiles: ["index.html", "js/a.js"],
  servedSources: [],
  needsVanillaWebChecks: true,
  needsPresentationWebChecks: true,
  needsInteractivePerfScan: false,
  hasBrowserQaTool: false
};

describe("harness-check-plan", () => {
  it("post_write plans static checks and early web smoke for vanilla web", () => {
    const state = createQaGateState();
    const planned = planHarnessAutoChecks({
      milestone: "post_write",
      sniff: vanillaSniff,
      state,
      registryToolNames: ["workspace_browser_verify"],
      changedFiles: ["index.html", "js/a.js", "js/b.js"],
      workspaceRoot: process.cwd()
    });
    expect(planned).toContain("workspace_consistency_check");
    expect(planned).toContain("workspace_integration_check");
    expect(planned).toContain("workspace_web_smoke");
    expect(planned).toContain("behavioral_verify");
  });

  it("milestone 5 auto-runs browser eyes after HTML writes without making them a Done demand", () => {
    const state = createQaGateState();
    const withoutIntent = planHarnessAutoChecks({
      milestone: 5,
      sniff: vanillaSniff,
      state,
      registryToolNames: ["workspace_browser_verify"],
      changedFiles: ["index.html", "js/a.js", "js/b.js"],
      workspaceRoot: process.cwd()
    });
    expect(withoutIntent).toContain("workspace_web_smoke");
    expect(withoutIntent).toContain("behavioral_verify");

    const bugReport = planHarnessAutoChecks({
      milestone: 5,
      sniff: vanillaSniff,
      state,
      registryToolNames: ["workspace_browser_verify"],
      changedFiles: ["index.html", "js/a.js", "js/b.js"],
      workspaceRoot: process.cwd(),
      actClass: "bug_report"
    });
    expect(bugReport).toContain("behavioral_verify");
    expect(bugReport).toContain("workspace_quality_scan");
  });

  it("does not make HTML a workplan/done browser requirement", () => {
    expect(
      isHarnessCheckApplicable(
        "behavioral_verify",
        vanillaSniff,
        ["index.html", "js/a.js"],
        ["workspace_browser_verify"],
        process.cwd()
      )
    ).toBe(false);
  });

  it("final includes perf scan when interactive work is sniffed", () => {
    const state = createQaGateState();
    const planned = planHarnessAutoChecks({
      milestone: "final",
      sniff: { ...vanillaSniff, needsInteractivePerfScan: true },
      state,
      registryToolNames: ["workspace_browser_verify"],
      changedFiles: ["index.html", "js/game.js"],
      workspaceRoot: process.cwd()
    });
    expect(planned).toContain("workspace_perf_scan");
    expect(planned).toContain("regression_ledger");
  });

  it("sniffs single-file inline HTML games for smoke and behavioral checks", async () => {
    const tmpDir = await makeTempDir("mokun-inline-html-");
    await writeFile(
      path.join(tmpDir, "game.html"),
      `<!doctype html><html><body><canvas></canvas><script>requestAnimationFrame(()=>{});</script></body></html>`,
      "utf8"
    );
    try {
      const sniff = await sniffVerificationContext({
        workspaceRoot: tmpDir,
        changedFiles: ["game.html"],
        registryToolNames: ["workspace_browser_verify"],
        state: createQaGateState()
      });
      const planned = planHarnessAutoChecks({
        milestone: "final",
        sniff,
        state: createQaGateState(),
        registryToolNames: ["workspace_browser_verify"],
        changedFiles: ["game.html"],
        workspaceRoot: tmpDir
      });

      expect(sniff.needsVanillaWebChecks).toBe(true);
      expect(sniff.needsInteractivePerfScan).toBe(true);
      expect(planned).toContain("workspace_web_smoke");
      expect(planned).toContain("behavioral_verify");
      expect(planned).toContain("workspace_perf_scan");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("plans the standalone HTML policy only when it is declared, never from wording", async () => {
    const tmpDir = await makeTempDir("mokun-standalone-html-");
    await writeFile(
      path.join(tmpDir, "game.html"),
      `<!doctype html><html><body><script>fetch("data.json")</script></body></html>`,
      "utf8"
    );
    try {
      const state = createQaGateState();
      const sniff = await sniffVerificationContext({
        workspaceRoot: tmpDir,
        changedFiles: ["game.html"],
        registryToolNames: ["workspace_browser_verify"],
        state
      });
      const base = {
        milestone: "post_write" as const,
        sniff,
        state,
        registryToolNames: ["workspace_browser_verify"],
        changedFiles: ["game.html"],
        workspaceRoot: tmpDir
      };
      expect(planHarnessAutoChecks(base)).not.toContain("workspace_standalone_html_policy");
      expect(
        planHarnessAutoChecks({ ...base, explicitChecks: ["workspace_standalone_html_policy"] })
      ).toContain("workspace_standalone_html_policy");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("plans applicable static checks without requiring ran* flags (L7)", () => {
    const state = createQaGateState();
    const planned = planHarnessAutoChecks({
      milestone: "post_write",
      sniff: vanillaSniff,
      state,
      registryToolNames: [],
      changedFiles: ["index.html", "js/a.js", "js/b.js"],
      workspaceRoot: process.cwd()
    });
    expect(planned).toContain("workspace_consistency_check");
    expect(planned).toContain("workspace_integration_check");
  });

  it("plans static checks when no evidence exists yet", () => {
    const state = createQaGateState();
    const planned = planHarnessAutoChecks({
      milestone: "post_write",
      sniff: vanillaSniff,
      state,
      registryToolNames: [],
      changedFiles: ["index.html", "js/a.js", "js/b.js"],
      workspaceRoot: process.cwd()
    });
    expect(planned).toContain("workspace_integration_check");
  });

  it("re-plans a failed project verify until fresh passing evidence exists", async () => {
    const tmpDir = await makeTempDir("mokun-evidence-project-");
    await writeFile(path.join(tmpDir, "a.ts"), "export const a = 1;\n");
    await writeFile(path.join(tmpDir, "b.ts"), "export const b = 1;\n");
    try {
      const changedFiles = ["a.ts", "b.ts"];
      const sniff = await sniffVerificationContext({
        workspaceRoot: tmpDir,
        changedFiles,
        registryToolNames: [],
        state: createQaGateState()
      });
      const ledger = new EvidenceLedger();
      await recordVerificationEvidence({
        ledger,
        workspaceRoot: tmpDir,
        subjects: changedFiles,
        results: [
          {
            name: "workspace_verify_project",
            content: JSON.stringify({ success: false, summary: "typecheck failed" })
          }
        ]
      });
      const afterFailure = await planHarnessAutoChecksFromEvidence({
        milestone: "final",
        sniff,
        registryToolNames: [],
        changedFiles,
        workspaceRoot: tmpDir,
        ledger
      });
      expect(afterFailure).toContain("workspace_verify_project");

      await recordVerificationEvidence({
        ledger,
        workspaceRoot: tmpDir,
        subjects: changedFiles,
        results: [
          {
            name: "workspace_verify_project",
            content: JSON.stringify({ success: true, summary: "typecheck passed" })
          }
        ]
      });
      const afterPass = await planHarnessAutoChecksFromEvidence({
        milestone: "final",
        sniff,
        registryToolNames: [],
        changedFiles,
        workspaceRoot: tmpDir,
        ledger
      });
      expect(afterPass).not.toContain("workspace_verify_project");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("sniffs presentation-only HTML (no scripts) for web smoke without behavioral verify", async () => {
    const tmpDir = await makeTempDir("mokun-presentation-html-");
    await writeFile(
      path.join(tmpDir, "index.html"),
      `<!doctype html><html><body><h1>Hello</h1><i class="ph ph-star"></i></body></html>`,
      "utf8"
    );
    try {
      const sniff = await sniffVerificationContext({
        workspaceRoot: tmpDir,
        changedFiles: ["index.html"],
        registryToolNames: ["workspace_browser_verify"],
        state: createQaGateState()
      });
      const planned = planHarnessAutoChecks({
        milestone: "final",
        sniff,
        state: createQaGateState(),
        registryToolNames: ["workspace_browser_verify"],
        changedFiles: ["index.html"],
        workspaceRoot: tmpDir
      });

      expect(sniff.needsVanillaWebChecks).toBe(false);
      expect(sniff.needsPresentationWebChecks).toBe(true);
      expect(planned).toContain("workspace_web_smoke");
      expect(planned).not.toContain("behavioral_verify");
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("plans stack_runnable_preflight for cargo workspaces at milestones and Done, not per write batch", async () => {
    const tmpDir = await makeTempDir("mokun-plan-rust-");
    await mkdir(path.join(tmpDir, "src"), { recursive: true });
    await writeFile(
      path.join(tmpDir, "Cargo.toml"),
      '[package]\nname = "demo"\nversion = "0.1.0"\n'
    );
    await writeFile(path.join(tmpDir, "src", "main.rs"), "fn main() {}\n");
    try {
      const rustSniff: VerificationSniff = {
        changedCodeFiles: ["src/main.rs"],
        changedWebFiles: [],
        servedSources: [],
        needsVanillaWebChecks: false,
        needsPresentationWebChecks: false,
        needsInteractivePerfScan: false,
        hasBrowserQaTool: false
      };
      const planned = planHarnessAutoChecks({
        milestone: "post_write",
        sniff: rustSniff,
        state: createQaGateState(),
        registryToolNames: [],
        changedFiles: ["src/main.rs"],
        workspaceRoot: tmpDir
      });
      expect(planned).not.toContain("stack_runnable_preflight");
      expect(planned).not.toContain("workspace_web_smoke");

      for (const milestone of [2, "final"] as const) {
        expect(
          planHarnessAutoChecks({
            sniff: rustSniff,
            state: createQaGateState(),
            registryToolNames: [],
            changedFiles: ["src/main.rs"],
            workspaceRoot: tmpDir,
            milestone
          })
        ).toContain("stack_runnable_preflight");
      }
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("WRITE_GATED_AUTO_CHECKS", () => {
  const plainCodeSniff: VerificationSniff = {
    changedCodeFiles: ["src/a.ts", "src/b.ts"],
    changedWebFiles: [],
    servedSources: [],
    needsVanillaWebChecks: false,
    needsPresentationWebChecks: false,
    needsInteractivePerfScan: false,
    hasBrowserQaTool: false
  };

  /**
   * Binds the tool surface to the gate. If a new check becomes demandable for a
   * plain code change and is a pinnable verifier, this fails until the surface
   * arms it too — otherwise the gate would demand evidence from a tool that is
   * not on the wire (and a mid-loop surface refresh costs a full KV re-prefill).
   */
  it("equals the final gate's demand for a plain code change, intersected with the pinnable surface", () => {
    const demanded = planHarnessAutoChecks({
      milestone: "final",
      sniff: plainCodeSniff,
      state: createQaGateState(),
      registryToolNames: [],
      changedFiles: ["src/a.ts", "src/b.ts"],
      workspaceRoot: path.join(makeTempDirSync("mokun-write-gated-"), "no-manifest")
    });
    const pinnable = new Set<string>(CODE_VERIFY_PIN_TOOLS);
    expect(demanded.filter((check) => pinnable.has(check)).sort()).toEqual(
      [...WRITE_GATED_AUTO_CHECKS].sort()
    );
  });

  it("stays change-shape independent so the tool block is byte-stable per submit", () => {
    // Same pins whether or not the change also touches web files — the surface
    // must not become a function of the working tree.
    const webish = planHarnessAutoChecks({
      milestone: "final",
      sniff: { ...plainCodeSniff, changedWebFiles: ["index.html"], needsVanillaWebChecks: true },
      state: createQaGateState(),
      registryToolNames: [],
      changedFiles: ["src/a.ts", "src/b.ts", "index.html"],
      workspaceRoot: path.join(makeTempDirSync("mokun-write-gated-"), "no-manifest")
    });
    for (const check of WRITE_GATED_AUTO_CHECKS) {
      expect(webish).toContain(check);
    }
  });
});

describe("WRITE_GATED_VERIFIER_WIRE_TOOLS", () => {
  /**
   * Internal auto-check ids are not wire tools. The post-write surface
   * invariant probes this list; probing the check ids (legacy frontdoors
   * excluded from the code wire) made every writing submit refresh the tools.
   */
  it("names only tools offered on the code wire, and the refresh query can load them", () => {
    for (const name of WRITE_GATED_VERIFIER_WIRE_TOOLS) {
      expect(CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS.has(name), name).toBe(false);
      expect(CODE_VERIFIER_REFRESH_TOOLS as readonly string[]).toContain(name);
      expect(WRITE_GATED_AUTO_CHECKS).toContain(name);
    }
  });

  it("is not the check-id list: some write-gated ids are off the code wire by design", () => {
    expect(
      WRITE_GATED_AUTO_CHECKS.filter((id) => CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS.has(id)).length
    ).toBeGreaterThan(0);
  });
});
