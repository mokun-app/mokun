import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { applyPostWriteVerification } from "./tool-call-post-effects-write-verify.js";

const runHarnessAutoVerification = vi.hoisted(() => vi.fn());

vi.mock("../../harness-auto-verify.js", () => ({
  runHarnessAutoVerification,
  presentChangedFiles: (_root: string, files: string[]) => files
}));

vi.mock("../../verification-router.js", () => ({
  nextMidTaskMilestone: () => null,
  sliceRequiresBrowserVerification: () => false
}));

vi.mock("../../project-map/index.js", () => ({
  loadProjectMap: vi.fn(async () => null),
  markPathsAfterWrites: vi.fn(async () => undefined),
  runProjectMapConsistencyCheck: vi.fn(async () => [])
}));

vi.mock("../chat-html-render-check.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../chat-html-render-check.js")>()),
  runChatHtmlRenderCheck: vi.fn(async () => undefined)
}));

function makeCtx(loopCtx: LoopTurnContext): PostEffectContext {
  return {
    loopCtx,
    workspaceRoot: "/tmp",
    isCodeMode: true,
    registryToolNames: ["workspace_consistency_check"],
    sink: {
      addSystemMessage: () => undefined
    },
    regularCalls: [],
    results: [],
    compactedResults: [],
    role: "main",
    preferredEditFormat: "replace",
    history: { getHistory: () => [] } as unknown as PostEffectContext["history"],
    loopGuard: {} as PostEffectContext["loopGuard"],
    requestLoopRecovery: () => ({ allowed: true, attempt: 1 }),
    resolveModelProfile: async () =>
      ({}) as Awaited<ReturnType<PostEffectContext["resolveModelProfile"]>>,
    runLoopRecovery: async () => ""
  } as unknown as PostEffectContext;
}

describe("applyPostWriteVerification verified progress", () => {
  beforeEach(() => {
    runHarnessAutoVerification.mockReset();
  });

  it("marks verified progress after a green mid-run auto-verify", async () => {
    const loopCtx = new LoopTurnContext();
    runHarnessAutoVerification.mockResolvedValue({
      milestone: "post_write",
      results: [
        { check: "workspace_consistency_check", success: true, summary: "ok", findings: [] }
      ],
      allPassed: true,
      message: "[AUTO VERIFY — post_write] ok"
    });

    await applyPostWriteVerification(makeCtx(loopCtx), {
      successfulWrites: [{ path: "f0.ts", tool: "workspace_replace" }],
      fileCount: 1,
      changedPaths: ["f0.ts"]
    });

    expect(loopCtx.verify.harnessVerifiedProgress).toBe(true);
  });

  it("does not mark progress on a failing mid-run auto-verify", async () => {
    const loopCtx = new LoopTurnContext();
    runHarnessAutoVerification.mockResolvedValue({
      milestone: "post_write",
      results: [
        { check: "workspace_consistency_check", success: false, summary: "broken", findings: [] }
      ],
      allPassed: false,
      message: "[AUTO VERIFY — post_write] fail"
    });

    await applyPostWriteVerification(makeCtx(loopCtx), {
      successfulWrites: [{ path: "a.ts", tool: "workspace_replace" }],
      fileCount: 2,
      changedPaths: ["a.ts"]
    });

    expect(loopCtx.verify.harnessVerifiedProgress).toBe(false);
  });

  it("traces each auto-verify check with the head of a failure", async () => {
    const loopCtx = new LoopTurnContext();
    runHarnessAutoVerification.mockResolvedValue({
      milestone: "post_write",
      results: [
        { check: "cargo-build", success: false, summary: "failed to open lock file", findings: [] },
        { check: "lint", success: true, summary: "ok", findings: [] },
        { check: "browser", success: false, skipped: true, summary: "no browser", findings: [] }
      ],
      allPassed: false,
      message: "[AUTO VERIFY — post_write] fail"
    });
    const traced: unknown[] = [];
    const ctx = {
      ...makeCtx(loopCtx),
      traceRecorder: { record: (event: unknown) => traced.push(event) }
    };

    await applyPostWriteVerification(ctx as unknown as PostEffectContext, {
      successfulWrites: [{ path: "src/a.rs", tool: "workspace_replace" }],
      fileCount: 1,
      changedPaths: ["src/a.rs"]
    });

    expect(traced).toEqual([
      expect.objectContaining({
        check: "auto_verify:cargo-build",
        outcome: "findings",
        detail: "failed to open lock file"
      }),
      expect.objectContaining({ check: "auto_verify:lint", outcome: "clean" }),
      expect.objectContaining({ check: "auto_verify:browser", outcome: "unavailable" })
    ]);
    expect(traced[1]).not.toHaveProperty("detail");
  });

  it("runs no auto-verify for a batch that only wrote scratch under .mokun/tmp/", async () => {
    const loopCtx = new LoopTurnContext();
    await applyPostWriteVerification(makeCtx(loopCtx), {
      successfulWrites: [{ path: ".mokun/tmp/repro/check.py", tool: "workspace_create" }],
      fileCount: 0,
      changedPaths: [".mokun/tmp/repro/check.py"]
    });
    expect(runHarnessAutoVerification).not.toHaveBeenCalled();
  });

  it("traces a check stopped by its deadline as unavailable, not clean", async () => {
    const loopCtx = new LoopTurnContext();
    runHarnessAutoVerification.mockResolvedValue({
      milestone: "post_write",
      results: [
        {
          check: "workspace_verify_project",
          success: true,
          summary: "ok",
          findings: [],
          notChecked: [{ check: "test", reason: "stopped by its time limit" }]
        }
      ],
      allPassed: true,
      message: "[AUTO VERIFY — post_write] ok"
    });
    const traced: unknown[] = [];
    const ctx = {
      ...makeCtx(loopCtx),
      traceRecorder: { record: (event: unknown) => traced.push(event) }
    };
    await applyPostWriteVerification(ctx as unknown as PostEffectContext, {
      successfulWrites: [{ path: "src/a.py", tool: "workspace_replace" }],
      fileCount: 1,
      changedPaths: ["src/a.py"]
    });
    expect(traced).toEqual([
      expect.objectContaining({
        check: "auto_verify:workspace_verify_project",
        outcome: "unavailable",
        detail: "ok | test: stopped by its time limit"
      })
    ]);
  });

  it("does not treat an empty allPassed plan as verified progress", async () => {
    const loopCtx = new LoopTurnContext();
    runHarnessAutoVerification.mockResolvedValue({
      milestone: "post_write",
      results: [],
      allPassed: true,
      message: "[AUTO VERIFY — post_write] No applicable checks pending."
    });

    await applyPostWriteVerification(makeCtx(loopCtx), {
      successfulWrites: [{ path: "a.ts", tool: "workspace_replace" }],
      fileCount: 1,
      changedPaths: ["a.ts"]
    });

    expect(loopCtx.verify.harnessVerifiedProgress).toBe(false);
  });
});

describe("applyPostWriteVerification design page without the design system", () => {
  it("reports a page that links none of the system once per run, into history", async () => {
    const root = makeTempDirSync("mokun-post-write-design-");
    const chat = path.join(root, "chats", "35d76c35-ca04-4e06-b60e-e89c676d9476");
    const files: Record<string, string> = {
      [path.join(root, ".mokun-chat-project.json")]: JSON.stringify({
        id: "p",
        design: { outputType: "website" }
      }),
      [path.join(root, "DESIGN.md")]: "# Glass",
      [path.join(root, "design-system", "tokens.css")]: ":root{--bg:#fff}",
      [path.join(chat, "artifacts", "home", "index.html")]:
        "<html><head><style>:root{--bg:#fff}</style></head><body>x</body></html>"
    };
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, content);
    }
    const messages: string[] = [];
    const ctx = {
      ...makeCtx(new LoopTurnContext()),
      workspaceRoot: chat,
      isCodeMode: false,
      sink: {
        addSystemMessage: (message: string) => messages.push(message)
      }
    } as unknown as PostEffectContext;
    const batch = {
      successfulWrites: [{ path: "artifacts/home/index.html", tool: "workspace_create" }],
      fileCount: 1,
      changedPaths: ["artifacts/home/index.html"]
    };

    await applyPostWriteVerification(ctx, batch);
    await applyPostWriteVerification(ctx, batch);

    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("design-system/tokens.css");
  });
});

describe("applyPostWriteVerification selection write scope", () => {
  const BEFORE = [
    "<html><body>",
    "<main><section><h2>Starter</h2></section><section><h2>Team</h2></section></main>",
    "<footer><p>Contact</p></footer>",
    "</body></html>"
  ].join("\n");

  async function writeTurn(after: string, preImage: string | null) {
    const root = makeTempDirSync("mokun-post-write-selection-");
    const page = path.join(root, "artifacts", "shop", "index.html");
    mkdirSync(path.dirname(page), { recursive: true });
    writeFileSync(page, after);
    const loopCtx = new LoopTurnContext({
      designSelections: [{ pageAbs: page, selectors: ["body > main > section:nth-of-type(1)"] }]
    });
    const messages: string[] = [];
    const traced: unknown[] = [];
    const ctx = {
      ...makeCtx(loopCtx),
      workspaceRoot: root,
      isCodeMode: false,
      traceSubmitId: "submit-1",
      traceRecorder: { record: (event: unknown) => traced.push(event) },
      preRunTree: {
        materializeCurrentRunPreImages: () => ({ restored: 0, skipped: [] }),
        currentRunPreImageText: () => preImage
      },
      sink: {
        addSystemMessage: (message: string) => messages.push(message)
      }
    } as unknown as PostEffectContext;
    await applyPostWriteVerification(ctx, {
      successfulWrites: [{ path: "artifacts/shop/index.html", tool: "patch_artifact" }],
      fileCount: 1,
      changedPaths: ["artifacts/shop/index.html"]
    });
    const checks = traced.filter(
      (event) => (event as { check?: string }).check === "design_selection_scope"
    );
    return { messages, checks };
  }

  it("reports and traces a rewrite that reaches outside the picked element", async () => {
    const { messages, checks } = await writeTurn(
      BEFORE.replace("<p>Contact</p>", "<p>Write to us</p>").replace("Starter", "Starter plan"),
      BEFORE
    );
    expect(messages.filter((message) => message.startsWith("[PAGE CHECK]"))).toHaveLength(1);
    expect(checks).toEqual([
      expect.objectContaining({
        type: "verification_check",
        submitId: "submit-1",
        subject: "artifacts/shop/index.html",
        outcome: "findings",
        findings: 1
      })
    ]);
  });

  it("only traces a write that stayed inside the selection", async () => {
    const { messages, checks } = await writeTurn(BEFORE.replace("Starter", "Starter plan"), BEFORE);
    expect(messages).toEqual([]);
    expect(checks).toEqual([expect.objectContaining({ outcome: "clean", findings: 0 })]);
  });

  it("traces unavailable when the checkpoint kept no pre-image", async () => {
    const { checks } = await writeTurn(BEFORE, null);
    expect(checks).toEqual([expect.objectContaining({ outcome: "unavailable" })]);
  });

  it.each([
    ["only a skipped check", [{ check: "browser", success: true, skipped: true }]],
    [
      "only a check with parts not checked",
      [{ check: "verify", success: true, notChecked: [{ check: "test", reason: "time limit" }] }]
    ]
  ])("does not mark progress for %s", async (_label, results) => {
    const loopCtx = new LoopTurnContext();
    runHarnessAutoVerification.mockResolvedValue({
      milestone: "post_write",
      results: results.map((r) => ({ summary: "ok", findings: [], ...r })),
      allPassed: true,
      message: "[AUTO VERIFY — post_write] ok"
    });

    await applyPostWriteVerification(makeCtx(loopCtx), {
      successfulWrites: [{ path: "a.ts", tool: "workspace_replace" }],
      fileCount: 1,
      changedPaths: ["a.ts"]
    });

    expect(loopCtx.verify.harnessVerifiedProgress).toBe(false);
  });

  it("keeps a real pass as progress beside an infra skip", async () => {
    const loopCtx = new LoopTurnContext();
    runHarnessAutoVerification.mockResolvedValue({
      milestone: "post_write",
      results: [
        { check: "lint", success: true, summary: "ok", findings: [] },
        { check: "browser", success: true, skipped: true, summary: "no browser", findings: [] }
      ],
      allPassed: true,
      message: "[AUTO VERIFY — post_write] ok"
    });

    await applyPostWriteVerification(makeCtx(loopCtx), {
      successfulWrites: [{ path: "a.ts", tool: "workspace_replace" }],
      fileCount: 1,
      changedPaths: ["a.ts"]
    });

    expect(loopCtx.verify.harnessVerifiedProgress).toBe(true);
  });
});
