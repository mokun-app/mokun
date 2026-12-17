import { renderRunControlState } from "./run-controls-render.js";
import { mkdir, writeFile } from "node:fs/promises";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { HarnessPolicyEngine } from "../policy/policy-engine.js";
import { LoopTurnContext } from "./loop-turn-context.js";
import { defaultTaskHarnessContext } from "../greenfield-task-detection.js";
import { filterRegularToolCalls, type ToolGuardSink } from "./tool-call-pre-guards.js";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";

function makeReadCall(id: string, filePath: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_read",
      arguments: JSON.stringify({ path: filePath })
    }
  };
}

function makeAnchoredReadCall(id: string, filePath: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_read",
      arguments: JSON.stringify({ path: filePath, include_anchors: true })
    }
  };
}

function makeAnchoredEditCall(id: string, filePath: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_edit_anchored",
      arguments: JSON.stringify({ files: [{ path: filePath, edits: [] }] })
    }
  };
}

function makeLsCall(id: string, dirPath: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_ls",
      arguments: JSON.stringify({ path: dirPath })
    }
  };
}

function makeWriteCall(id: string, filePath: string, content: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "workspace_create",
      arguments: JSON.stringify({ path: filePath, content })
    }
  };
}

function makeShellCall(id: string, command: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "shell_exec",
      arguments: JSON.stringify({ command })
    }
  };
}

function makeSink(): ToolGuardSink & {
  toolMessages: string[];
  systemMessages: string[];
  steerNotes: string[];
} {
  const toolMessages: string[] = [];
  const systemMessages: string[] = [];
  const steerNotes: string[] = [];
  return {
    toolMessages,
    systemMessages,
    steerNotes,
    addToolMessage: (_id, content) => toolMessages.push(content),
    addSystemMessage: (content) => systemMessages.push(content),
    emitToolCall: vi.fn(),
    emitToolResult: vi.fn(),
    addSteerNote: (_id, note) => steerNotes.push(note),
    addStructuredControl: (_key, state) =>
      systemMessages.push(renderRunControlState(state, "verbose")),
    recordTurnFailed: vi.fn()
  };
}

/** Steer notes plus recovery system messages (structured control is not wired in unit sinks). */
function harnessSteeringText(sink: ReturnType<typeof makeSink>): string {
  return `${sink.steerNotes.join("\n")}\n${sink.systemMessages.join("\n")}`;
}

const MODIFIED_READ_STEER_RE =
  /\[RECOVERY MODE: modified_read\]|GUIDANCE|modified|re-read|repair|Repair hint:/i;

function makePlaywrightCall(id: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "mcp_playwright_browser_take_screenshot",
      arguments: JSON.stringify({ path: "./shot.png" })
    }
  };
}

function makeInlineWidgetCall(id: string): ProviderToolCall {
  return {
    id,
    type: "function",
    function: {
      name: "create_inline_widget",
      arguments: JSON.stringify({
        kind: "image-gallery",
        title: "Gallery",
        items: [{ title: "One", imageUrl: "https://example.com/one.jpg" }]
      })
    }
  };
}

describe("filterRegularToolCalls", () => {
  it("redirects an attachment dataset through the full chat pre-guard pipeline", async () => {
    const workspaceRoot = makeTempDirSync("mokun-tabular-pipeline-");
    const relativePath = "uploads/current/accounts.csv";
    mkdirSync(path.join(workspaceRoot, "uploads/current"), { recursive: true });
    // Bulk for the live window: a small attachment reads like any file.
    const rows = Array.from({ length: 3_000 }, (_, i) => `account-${i},${i * 7}.50`);
    writeFileSync(path.join(workspaceRoot, relativePath), `account,balance\n${rows.join("\n")}\n`);
    const loopCtx = new LoopTurnContext({
      responseMode: "chat",
      attachmentEvidenceTargets: [
        { path: relativePath, filename: "accounts.csv", kind: "document", analysisReady: true }
      ]
    });
    const sink = makeSink();

    try {
      const result = await filterRegularToolCalls({
        regularCalls: [makeReadCall("attachment-read", relativePath)],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot,
        sink
      });

      expect(result.regularCalls).toHaveLength(0);
      expect(result.shouldContinueLoop).toBe(true);
      expect(sink.toolMessages.join("\n")).toContain("run_analysis");
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it.each(["local_fragile", "local_capable", "hosted"] as const)(
    "blocks the first authoritative attachment rediscovery under the real %s policy",
    async (servingClass) => {
      const loopCtx = new LoopTurnContext({
        responseMode: "chat",
        userMessage: "Analyze the attached CSV",
        taskHarness: { ...defaultTaskHarnessContext(), servingClass }
      });
      loopCtx.seedAttachmentPaths([
        {
          path: "uploads/current/accounts.csv",
          filename: "accounts.csv",
          kind: "document",
          analysisReady: true
        }
      ]);
      const sink = makeSink();

      const result = await filterRegularToolCalls({
        regularCalls: [makeLsCall("rediscover", "uploads")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        policyEngine: new HarnessPolicyEngine(),
        sink
      });

      expect(result.regularCalls).toEqual([]);
      expect(sink.toolMessages.join("\n")).toContain("current tabular attachment");
    }
  );

  it("redirects generic bulk reads through the executor-owned analysis route", async () => {
    const workspaceRoot = makeTempDirSync("mokun-tabular-capable-");
    const relativePath = "data/accounts.csv";
    mkdirSync(path.join(workspaceRoot, "data"), { recursive: true });
    // Bulk by measurement (~30k tokens against the default window's ~3.9k
    // share), not by the .csv extension — a two-row table reads normally.
    const rows = Array.from({ length: 3_000 }, (_, i) => `account-${i},${i * 13}`);
    writeFileSync(path.join(workspaceRoot, relativePath), `account,balance\n${rows.join("\n")}\n`);
    writeFileSync(path.join(workspaceRoot, "data/small.csv"), "account,balance\nchecking,100\n");
    const loopCtx = new LoopTurnContext({
      responseMode: "chat",
      taskHarness: { ...defaultTaskHarnessContext(), servingClass: "hosted" }
    });
    const sink = makeSink();

    try {
      const small = await filterRegularToolCalls({
        regularCalls: [makeReadCall("small-read", "data/small.csv")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot,
        policyEngine: new HarnessPolicyEngine(),
        sink
      });
      expect(small.regularCalls.map((call) => call.id)).toEqual(["small-read"]);

      const result = await filterRegularToolCalls({
        regularCalls: [makeReadCall("ordinary-read", relativePath)],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot,
        policyEngine: new HarnessPolicyEngine(),
        sink
      });
      expect(result.regularCalls).toEqual([]);
      expect(sink.toolMessages.join("\n")).toContain("run_analysis");
    } finally {
      rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
  it("steers repeated reads of files modified this session once the loop threshold is exceeded", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.filesModifiedThisSession.set("src/a.ts", "workspace_replace");
    const sink = makeSink();
    const base = {
      spawnCallCount: 0,
      role: "main" as const,
      loopCtx,
      preferredEditFormat: "replace" as const,
      workspaceRoot: "/tmp",
      sink
    };

    for (const id of ["1", "2", "3"]) {
      const result = await filterRegularToolCalls({
        ...base,
        regularCalls: [makeReadCall(id, "src/a.ts")]
      });
      expect(result.shouldContinueLoop).toBe(false);
      expect(result.regularCalls).toHaveLength(1);
    }

    const fourth = await filterRegularToolCalls({
      ...base,
      regularCalls: [makeReadCall("4", "src/a.ts")]
    });

    expect(fourth.regularCalls).toHaveLength(1);
    expect(fourth.shouldContinueLoop).toBe(false);
    expect(harnessSteeringText(sink)).toMatch(MODIFIED_READ_STEER_RE);
  });

  it("keeps steering modified-read under the policy engine once recovery is required", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.filesModifiedThisSession.set("src/a.ts", "workspace_replace");
    const sink = makeSink();
    const policyEngine = new HarnessPolicyEngine();

    for (const id of ["1", "2"]) {
      const result = await filterRegularToolCalls({
        regularCalls: [makeReadCall(id, "src/a.ts")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        policyEngine,
        sink
      });
      expect(result.regularCalls).toHaveLength(1);
    }

    const third = await filterRegularToolCalls({
      regularCalls: [makeReadCall("3", "src/a.ts")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      policyEngine,
      sink
    });
    const fourth = await filterRegularToolCalls({
      regularCalls: [makeReadCall("4", "src/a.ts")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      policyEngine,
      sink
    });

    expect(third.regularCalls).toHaveLength(1);
    expect(fourth.regularCalls).toHaveLength(1);
    expect(sink.steerNotes.join("\n") + sink.systemMessages.join("\n")).toMatch(
      MODIFIED_READ_STEER_RE
    );
    expect(sink.toolMessages.filter((m) => m.includes("[BLOCKED: workspace_read."))).toHaveLength(
      0
    );
  });

  it("modified-read loop is window-aware: distinct windows never block, only same-window re-reads do", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.filesModifiedThisSession.set("src/big.ts", "workspace_replace");
    const sink = makeSink();
    const policyEngine = new HarnessPolicyEngine();
    const run = (calls: ProviderToolCall[]) =>
      filterRegularToolCalls({
        regularCalls: calls,
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        policyEngine,
        sink
      });
    const readWindow = (id: string, offset: number) => ({
      id,
      type: "function" as const,
      function: {
        name: "workspace_read",
        arguments: JSON.stringify({ path: "src/big.ts", offset, limit: 100 })
      }
    });

    // Progressive paging through a large file (distinct windows) is valuable —
    // it must never trip the modified-read block. All 6 read windows arrive in
    // ONE turn so the explore budget (per-turn) cannot steal the assertion.
    const firstBatch = await run([
      readWindow("d0", 0),
      readWindow("d1", 100),
      readWindow("d2", 200),
      readWindow("d3", 300),
      readWindow("d4", 400),
      readWindow("d5", 500)
    ]);
    expect(firstBatch.regularCalls).toHaveLength(6);
    expect(sink.toolMessages.filter((m) => m.includes("[BLOCKED: workspace_read."))).toHaveLength(
      0
    );

    // Re-reading the SAME window is thrash — steer from the third one (no hard-block).
    for (let i = 0; i < 3; i++) {
      const result = await run([readWindow(`r${i}`, 0)]);
      expect(result.regularCalls, `same-window re-read #${i}`).toHaveLength(1);
    }
    expect(sink.toolMessages.filter((m) => m.includes("[BLOCKED: workspace_read."))).toHaveLength(
      0
    );
    expect(sink.steerNotes.join("\n") + sink.systemMessages.join("\n")).toMatch(
      MODIFIED_READ_STEER_RE
    );
  });

  it("allows repeated inline widget calls through the idempotent renderer path", async () => {
    const loopCtx = new LoopTurnContext({ responseMode: "chat" });
    const sink = makeSink();

    const result = await filterRegularToolCalls({
      regularCalls: [makeInlineWidgetCall("widget-2")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    expect(result.regularCalls).toHaveLength(1);
    expect(result.shouldContinueLoop).toBe(false);
    expect(sink.steerNotes).toHaveLength(0);
    expect(sink.toolMessages).toHaveLength(0);
  });

  it("does not suggest project verification for repeated workspace_ls in chat mode", async () => {
    const loopCtx = new LoopTurnContext({ responseMode: "chat" });
    const sink = makeSink();

    for (let i = 1; i <= 3; i++) {
      await filterRegularToolCalls({
        regularCalls: [makeLsCall(String(i), "artifacts")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace",
        workspaceRoot: "/tmp",
        sink
      });
    }

    const notes = sink.steerNotes.join("\n");
    expect(notes).not.toContain("workspace_verify_project");
    expect(notes).not.toContain("Repeated workspace_ls");
  });

  it("leaves stale-write enforcement to the write tool while recovery is open", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.qaGateState.anchorRecoveryRequired = true;
    loopCtx.qaGateState.anchorRecoveryPath = "index.html";
    const sink = makeSink();

    const result = await filterRegularToolCalls({
      regularCalls: [
        makeAnchoredReadCall("read", "index.html"),
        makeAnchoredEditCall("parallel-write", "index.html"),
        makeWriteCall("unrelated", "other.html", "changed"),
        makePlaywrightCall("p1")
      ],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      sink
    });

    expect(result.regularCalls.map((call) => call.id)).toEqual([
      "read",
      "parallel-write",
      "unrelated",
      "p1"
    ]);
    expect(harnessSteeringText(sink)).not.toMatch(/Recovery order/i);
    expect(sink.toolMessages).toHaveLength(0);
  });

  it("keeps an empty create over an existing file blocked on repeat — demoting would wipe it", async () => {
    const root = await makeTempDir("mokun-policy-create-");
    const large = `${"x".repeat(13_000)}\n`;
    await writeFile(path.join(root, "index.html"), large, "utf8");
    const loopCtx = new LoopTurnContext();
    const sink = makeSink();
    const policyEngine = new HarnessPolicyEngine();
    const run = () =>
      filterRegularToolCalls({
        regularCalls: [makeWriteCall("create", "index.html", "")],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "replace" as const,
        workspaceRoot: root,
        policyEngine,
        sink
      });
    const first = await run();
    expect(first.regularCalls).toHaveLength(0);
    // This guard is stickyRecoverable for a reason: demoting to steer lets the
    // call through, and the call wipes a real file. The model always has a legal alternative
    // (read, then workspace_replace), so a permanent block is not a deadlock.
    const second = await run();
    expect(second.regularCalls).toHaveLength(0);
    const blocked = sink.toolMessages.join("\n");
    expect(blocked).toContain("workspace_create_existing");
    expect(blocked).toContain("do not retry create");
    expect(blocked).not.toMatch(/Prefer `workspace_create`/);
    expect(policyEngine.incidents()).toHaveLength(0);
  });

  it("host-upgrades create-on-existing for small files (replace profile)", async () => {
    const root = await makeTempDir("mokun-policy-upgrade-");
    await mkdir(path.join(root, "prisma"), { recursive: true });
    await writeFile(
      path.join(root, "prisma/schema.prisma"),
      'generator client {\n  provider = "prisma-client-js"\n}\n',
      "utf8"
    );
    const sink = makeSink();
    const result = await filterRegularToolCalls({
      regularCalls: [
        makeWriteCall(
          "create",
          "prisma/schema.prisma",
          'generator client {\n  provider = "prisma-client-js"\n}\nmodel Project { id String }\n'
        )
      ],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "replace" as const,
      workspaceRoot: root,
      policyEngine: new HarnessPolicyEngine(),
      sink
    });
    expect(result.regularCalls).toHaveLength(1);
    expect(sink.toolMessages.join("\n")).not.toContain("workspace_create_existing");
  });

  it("host-upgrades create-on-existing for whole-file edit profiles even on larger files", async () => {
    const root = await makeTempDir("mokun-policy-whole-");
    await mkdir(path.join(root, "src"), { recursive: true });
    const large = `${"line\n".repeat(4000)}`;
    await writeFile(path.join(root, "src/big.ts"), large, "utf8");
    const sink = makeSink();
    const result = await filterRegularToolCalls({
      regularCalls: [makeWriteCall("create", "src/big.ts", "export const ok = 1;\n")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "whole" as const,
      workspaceRoot: root,
      policyEngine: new HarnessPolicyEngine(),
      sink
    });
    expect(result.regularCalls).toHaveLength(1);
    expect(sink.toolMessages.join("\n")).not.toContain("workspace_create_existing");
  });

  it("allows workspace_create overwrite when the existing file is a disposable placeholder stub", async () => {
    const root = await makeTempDir("mokun-policy-placeholder-");
    await mkdir(path.join(root, "src/app/admin/pages"), { recursive: true });
    await writeFile(
      path.join(root, "src/app/admin/pages/page.tsx"),
      `"use client";\nexport default function Page() { return <div>Pages</div>; }\n`,
      "utf8"
    );
    const sink = makeSink();
    const result = await filterRegularToolCalls({
      regularCalls: [
        makeWriteCall(
          "create",
          "src/app/admin/pages/page.tsx",
          `"use client";\nimport { useState } from "react";\nexport default function AdminPages() { return null; }\n`
        )
      ],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "replace" as const,
      workspaceRoot: root,
      policyEngine: new HarnessPolicyEngine(),
      sink
    });
    expect(result.regularCalls).toHaveLength(1);
    expect(sink.toolMessages).toHaveLength(0);
    expect(sink.steerNotes.join("\n")).not.toContain("workspace_create_existing");
  });

  it("allows workspace_create overwrite when the existing file is a bootstrap stub", async () => {
    const root = await makeTempDir("mokun-policy-stub-");
    const { VANILLA_WEB_STUBS } =
      await import("../../tools/stack-bootstrap/scaffold-fingerprint.js");
    await mkdir(path.join(root, "js"), { recursive: true });
    await writeFile(path.join(root, "js/main.js"), VANILLA_WEB_STUBS["js/main.js"]!, "utf8");
    const sink = makeSink();
    const result = await filterRegularToolCalls({
      regularCalls: [makeWriteCall("create", "js/main.js", "export function boot() {}\n")],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "replace" as const,
      workspaceRoot: root,
      policyEngine: new HarnessPolicyEngine(),
      sink
    });
    expect(result.regularCalls).toHaveLength(1);
    expect(sink.toolMessages).toHaveLength(0);
    expect(sink.steerNotes.join("\n")).not.toContain("workspace_create_existing");
  });

  // Audit invariant 1 (N1 / C1 / C6): the exit a mode advertises must pass every
  // pre-guard armed for its subject — under the composed state that armed it.
  describe("executable remedy under the state that armed it (N1 / C6)", () => {
    async function largeHtml(): Promise<{ root: string; rel: string }> {
      const root = await makeTempDir("mokun-large-html-");
      const rel = "firma.html";
      await writeFile(
        path.join(root, rel),
        `<!DOCTYPE html>\n${'<li><i class="ph ph-check"></i><span>Item</span></li>\n'.repeat(400)}`,
        "utf8"
      );
      return { root, rel };
    }

    it("an empty create on an existing path names read + replace, never create→append (C6)", async () => {
      const { root, rel } = await largeHtml();
      const loopCtx = new LoopTurnContext();
      loopCtx.filesModifiedThisSession.set(rel, "workspace_replace");
      const sink = makeSink();
      const create: ProviderToolCall = {
        id: "big",
        type: "function",
        function: {
          name: "workspace_create",
          arguments: JSON.stringify({ path: rel, content: "" })
        }
      };
      const result = await filterRegularToolCalls({
        regularCalls: [create],
        spawnCallCount: 0,
        role: "main",
        loopCtx,
        preferredEditFormat: "hashline",
        workspaceRoot: root,
        policyEngine: new HarnessPolicyEngine(),
        sink
      });
      expect(result.regularCalls).toHaveLength(0);
      const served = sink.toolMessages.join("\n");
      expect(served).toContain("workspace_create_existing");
      expect(served).toContain("workspace_replace");
      expect(served).not.toMatch(/then workspace_append/i);
    });
  });

  it("steers an out-of-slice write without hard-blocking (L3)", async () => {
    const loopCtx = new LoopTurnContext({
      userMessage: "Build the Backrooms exploration game from the full specification"
    });
    loopCtx.plan.setSlicePlan({
      activeIndex: 0,
      slices: [
        {
          id: "core",
          title: "Core room",
          allowedPatterns: ["src/core/**"],
          acceptanceChecks: []
        }
      ]
    });
    const sink = makeSink();
    const result = await filterRegularToolCalls({
      regularCalls: [makeWriteCall("write", "src/rooms/backrooms.ts", "export {}")],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: "/tmp",
      policyEngine: new HarnessPolicyEngine(),
      sink
    });
    expect(result.regularCalls.map((call) => call.id)).toEqual(["write"]);
    expect(result.shouldContinueLoop).toBe(false);
    expect(sink.toolMessages).toHaveLength(0);
    expect(sink.steerNotes.join("\n")).not.toContain("SLICE SCOPE");
    expect(sink.steerNotes.join("\n")).not.toContain("[BLOCKED:");
  });

  it("steers shell_exec that authors out-of-slice paths during runnable-core (no hard block)", async () => {
    const root = await makeTempDir("mokun-shell-slice-");
    const loopCtx = new LoopTurnContext();
    loopCtx.plan.setSlicePlan({
      activeIndex: 0,
      slices: [
        {
          id: "runnable-core",
          title: "Runnable core",
          allowedPatterns: ["index.html", "css/main.css", "js/main.js"],
          acceptanceChecks: []
        },
        {
          id: "modular-core",
          title: "Extract modules",
          allowedPatterns: ["js/**"],
          acceptanceChecks: []
        }
      ]
    });
    const sink = makeSink();
    const result = await filterRegularToolCalls({
      regularCalls: [
        makeShellCall(
          "shell",
          `python3 - <<'PY'\nfiles = {"js/engine.js": "x"}\nfor path, content in files.items():\n  open(path, "w").write(content)\nPY`
        )
      ],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: root,
      policyEngine: new HarnessPolicyEngine(),
      sink
    });
    // Slice scope no longer steers. The shell call proceeds.
    expect(result.regularCalls).toHaveLength(1);
    expect(sink.steerNotes.join("\n") + sink.toolMessages.join("\n")).not.toMatch(
      /SLICE SCOPE|out-of-slice/i
    );
  });

  it("allows shell_exec writing an in-slice path during runnable-core", async () => {
    const root = await makeTempDir("mokun-shell-slice-ok-");
    const loopCtx = new LoopTurnContext();
    loopCtx.plan.setSlicePlan({
      activeIndex: 0,
      slices: [
        {
          id: "runnable-core",
          title: "Runnable core",
          allowedPatterns: ["index.html", "css/main.css", "js/main.js"],
          acceptanceChecks: []
        }
      ]
    });
    const sink = makeSink();
    const result = await filterRegularToolCalls({
      regularCalls: [makeShellCall("shell", `python3 -c "open('js/main.js','w').write('ok')" `)],
      spawnCallCount: 0,
      role: "main",
      loopCtx,
      preferredEditFormat: "replace",
      workspaceRoot: root,
      policyEngine: new HarnessPolicyEngine(),
      sink
    });
    expect(result.regularCalls).toHaveLength(1);
    expect(sink.toolMessages).toHaveLength(0);
  });

  it("notes the scratch area once per run, not on every scratch write", async () => {
    const root = await makeTempDir("mokun-policy-scratch-note-");
    const sink = makeSink();
    const result = await filterRegularToolCalls({
      regularCalls: [
        makeWriteCall("a", ".mokun/tmp/one.html", "<p>1</p>"),
        makeWriteCall("b", ".mokun/tmp/two.html", "<p>2</p>")
      ],
      spawnCallCount: 0,
      role: "main",
      loopCtx: new LoopTurnContext(),
      preferredEditFormat: "replace" as const,
      workspaceRoot: root,
      policyEngine: new HarnessPolicyEngine(),
      sink
    });
    expect(result.regularCalls).toHaveLength(2);
    expect(
      sink.steerNotes.filter((note) => note.startsWith("[GUIDANCE: scratch_write]"))
    ).toHaveLength(1);
  });
});
