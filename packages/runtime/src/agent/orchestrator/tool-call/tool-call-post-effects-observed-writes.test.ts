import { mkdir, writeFile, access } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { VANILLA_WEB_STUBS } from "../../../tools/stack-bootstrap/scaffold-fingerprint.js";

import { defaultTaskHarnessContext } from "../../task-harness/task-harness-types.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import {
  bookObservedToolWrites,
  collectAndAnnounceWrites
} from "./tool-call-post-effects-writes.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";
import { buildPrecisionEditRecoveryMode } from "../../policy/recovery/recovery-mode-edit-builders.js";
import {
  consecutiveMatchMissCount,
  MAX_CONSECUTIVE_MATCH_MISS,
  recordMatchMissFailure
} from "../edit-recovery-policy.js";

function call(id: string, name: string, args: Record<string, unknown>) {
  return {
    id,
    type: "function" as const,
    function: {
      name,
      arguments: JSON.stringify(args)
    }
  };
}

function makeCtx(loopCtx: LoopTurnContext) {
  const systemMessages: string[] = [];
  const ctx = {
    loopCtx,
    workspaceRoot: "/tmp",
    preferredEditFormat: "replace",
    isCodeMode: true,
    requestLoopRecovery: () => ({ allowed: true, attempt: 1 }),
    sink: {
      addSystemMessage: (content: string) => systemMessages.push(content)
    },
    regularCalls: [] as ReturnType<typeof call>[],
    results: [] as Array<{ id: string; name: string; content: string }>
  } as unknown as PostEffectContext;
  return { ctx, systemMessages };
}

async function announce(
  ctx: PostEffectContext,
  calls: ReturnType<typeof call>[],
  contents: string[]
) {
  const mutable = ctx as unknown as {
    regularCalls: typeof calls;
    results: Array<{ id: string; name: string; content: string }>;
  };
  mutable.regularCalls = calls;
  mutable.results = calls.map((c, i) => ({
    id: c.id,
    name: c.function.name,
    content: contents[i] ?? '{"success":true}'
  }));
  bookObservedToolWrites(ctx);
  return collectAndAnnounceWrites(ctx);
}

describe("collectAndAnnounceWrites observed paths", () => {
  it("books nothing for a call the harness refused, whatever its words", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const edit = call("1", "workspace_replace", { path: "src/tides.ts" });
    Object.assign(ctx, {
      regularCalls: [edit],
      results: [
        { id: "1", name: "workspace_replace", content: "Not while planning.", harnessRefusal: true }
      ]
    });
    bookObservedToolWrites(ctx);
    await collectAndAnnounceWrites(ctx);
    expect([...loopCtx.files.filesModifiedThisSession.keys()]).toEqual([]);
  });

  it("records both ends of workspace_move", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [call("1", "workspace_move", { from: "src/old.ts", to: "src/new.ts" })],
      ['{"success":true,"writtenPaths":["src/old.ts","src/new.ts"]}']
    );
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual(["src/old.ts", "src/new.ts"]);
    expect(loopCtx.files.filesModifiedThisSession.get("src/old.ts")).toBe("workspace_move");
    expect(loopCtx.files.filesModifiedThisSession.get("src/new.ts")).toBe("workspace_move");
  });

  it("leaves a stub stylesheet on disk when another stylesheet is written", async () => {
    const root = await makeTempDir("mokun-css-write-");
    await mkdir(path.join(root, "css"), { recursive: true });
    await writeFile(path.join(root, "css/styles.css"), VANILLA_WEB_STUBS["css/styles.css"]!);
    const loopCtx = new LoopTurnContext();
    const { ctx, systemMessages } = makeCtx(loopCtx);
    (ctx as { workspaceRoot: string }).workspaceRoot = root;
    await announce(
      ctx,
      [call("1", "workspace_create", { path: "css/main.css", content: "body{}" })],
      ['{"success":true,"path":"css/main.css"}']
    );
    await expect(access(path.join(root, "css/styles.css"))).resolves.toBeUndefined();
    expect(loopCtx.files.filesModifiedThisSession.has("css/styles.css")).toBe(false);
    expect(systemMessages.join("\n")).not.toContain("orphan");
  });

  it("does not establish the scaffold from a hand-written manifest alone", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    await announce(
      ctx,
      [call("1", "workspace_create", { path: "package.json", content: "{}" })],
      ['{"success":true,"path":"package.json"}']
    );
    expect(loopCtx.scaffold.establishedPaths.has("package.json")).toBe(true);
    expect(loopCtx.scaffold.scaffoldEstablished).toBe(false);
    expect(loopCtx.files.filesModifiedThisSession.has(".mokun/stack-bootstrap.json")).toBe(false);
  });

  it("books a create beside a failing verify once, before the batch's evidence reads the ledger", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const calls = [
      call("1", "workspace_create", { path: "src/new.ts", content: "export {};" }),
      call("2", "workspace_verify_project", {})
    ];
    const mutable = ctx as unknown as { regularCalls: typeof calls; results: unknown[] };
    mutable.regularCalls = calls;
    mutable.results = [
      { id: "1", name: "workspace_create", content: '{"success":true,"path":"src/new.ts"}' },
      { id: "2", name: "workspace_verify_project", content: '{"success":false,"summary":"red"}' }
    ];

    bookObservedToolWrites(ctx);
    expect([...loopCtx.files.filesModifiedThisSession.keys()]).toEqual(["src/new.ts"]);
    const epoch = loopCtx.files.writeEpoch();

    const summary = collectAndAnnounceWrites(ctx);
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual(["src/new.ts"]);
    expect(loopCtx.files.writeEpoch()).toBe(epoch);
  });

  it("books nothing for a failed write call", () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const calls = [call("1", "workspace_create", { path: "src/new.ts", content: "x" })];
    const mutable = ctx as unknown as { regularCalls: typeof calls; results: unknown[] };
    mutable.regularCalls = calls;
    mutable.results = [{ id: "1", name: "workspace_create", content: "Error: target exists" }];
    bookObservedToolWrites(ctx);
    expect(loopCtx.files.filesModifiedThisSession.size).toBe(0);
  });

  it("records every workspace_delete paths[] entry", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [call("1", "workspace_delete", { paths: ["a.ts", "b.ts"] })],
      ['{"success":true}']
    );
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual(["a.ts", "b.ts"]);
  });

  it("records run_analysis output_file and plots from writtenPaths", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [call("1", "run_analysis", { code: "result = 1", output_file: "artifacts/out.json" })],
      [
        JSON.stringify({
          success: true,
          outputFile: "artifacts/out.json",
          plots: [{ path: "artifacts/charts/plot1.png" }],
          writtenPaths: ["artifacts/out.json", "artifacts/charts/plot1.png"]
        })
      ]
    );
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual([
      "artifacts/out.json",
      "artifacts/charts/plot1.png"
    ]);
  });

  it("records every checkpoint-reverted path from structured writtenPaths", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [call("1", "workspace_revert", { scope: "current_submit", cause: "bad edit" })],
      [
        JSON.stringify({
          success: true,
          restored: ["src/a.ts"],
          deleted: ["src/new.ts"],
          writtenPaths: ["src/a.ts", "src/new.ts"]
        })
      ]
    );
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual(["src/a.ts", "src/new.ts"]);
    expect(loopCtx.files.filesModifiedThisSession.get("src/a.ts")).toBe("workspace_revert");
  });

  it("does not treat stdout-only analysis as a file mutation", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [call("1", "run_analysis", { code: "result = 1" })],
      [
        JSON.stringify({
          success: true,
          result: 1,
          writtenPaths: [],
          pathObservationUnavailable: "stdout_only"
        })
      ]
    );
    expect(summary).toBeNull();
    expect(loopCtx.files.filesModifiedThisSession.size).toBe(0);
  });

  it("records bootstrap scaffold from structured writtenPaths, not prose", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [call("1", "workspace_bootstrap_stack", { action: "bootstrap", stack: "vite-react" })],
      [
        JSON.stringify({
          success: true,
          message: "Bootstrapped.",
          writtenPaths: [".mokun/stack-bootstrap.json", "package.json"]
        })
      ]
    );
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual([
      ".mokun/stack-bootstrap.json",
      "package.json"
    ]);
    expect(loopCtx.scaffold.establishedPaths.has("package.json")).toBe(true);
  });

  it("never records failed or blocked writers", async () => {
    const loopCtx = new LoopTurnContext();
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [
        call("1", "workspace_move", { from: "a.ts", to: "b.ts" }),
        call("2", "download_file", { url: "https://example.com/x.bin" })
      ],
      [
        JSON.stringify({ success: false, error: "target exists" }),
        '{"success":true,"path":"uploads/x.bin","writtenPaths":["uploads/x.bin"]}'
      ]
    );
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual(["uploads/x.bin"]);
    expect(loopCtx.files.filesModifiedThisSession.has("a.ts")).toBe(false);
  });

  it("records a same-file prefix-commit without clearing recovery or edit-recovery state", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.armRecoveryMode(buildPrecisionEditRecoveryMode("app.ts", "replace"));
    for (let i = 0; i < 2; i++) {
      recordMatchMissFailure(loopCtx.editRecovery, "app.ts", {
        nextAction: "targeted_workspace_read"
      });
    }
    expect(consecutiveMatchMissCount(loopCtx.editRecovery, "app.ts")).toBeGreaterThanOrEqual(
      MAX_CONSECUTIVE_MATCH_MISS
    );
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [
        call("1", "workspace_replace", {
          path: "app.ts",
          edits: [{ old_string: "a", new_string: "b" }]
        })
      ],
      [
        JSON.stringify({
          success: false,
          partial: true,
          path: "app.ts",
          edits_requested: 2,
          edits_applied: 1,
          failed_index: 1,
          additions: 1,
          deletions: 0
        })
      ]
    );
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual(["app.ts"]);
    expect(loopCtx.files.filesModifiedThisSession.get("app.ts")).toBe("workspace_replace");
    expect(loopCtx.activeRecoveryMode?.kind).toBe("precision_edit");
    expect(consecutiveMatchMissCount(loopCtx.editRecovery, "app.ts")).toBeGreaterThanOrEqual(
      MAX_CONSECUTIVE_MATCH_MISS
    );
  });

  it("keeps a path-bound recovery armed when the write lands on another file", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.armRecoveryMode(buildPrecisionEditRecoveryMode("a.ts", "replace"));
    const { ctx } = makeCtx(loopCtx);
    await announce(
      ctx,
      [call("1", "workspace_replace", { path: "b.ts", old_string: "x", new_string: "y" })],
      ['{"success":true}']
    );
    expect(loopCtx.activeRecoveryMode?.kind).toBe("precision_edit");
  });

  it("clears a path-bound recovery on a write to its path, beside a partial replace elsewhere", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.armRecoveryMode(buildPrecisionEditRecoveryMode("a.ts", "replace"));
    const { ctx } = makeCtx(loopCtx);
    await announce(
      ctx,
      [
        call("1", "workspace_replace", {
          path: "b.ts",
          edits: [{ old_string: "x", new_string: "y" }]
        }),
        call("2", "workspace_replace", { path: "a.ts", old_string: "x", new_string: "y" })
      ],
      [
        JSON.stringify({
          success: false,
          partial: true,
          path: "b.ts",
          edits_requested: 2,
          edits_applied: 1,
          failed_index: 1,
          additions: 1,
          deletions: 0
        }),
        '{"success":true}'
      ]
    );
    expect(loopCtx.activeRecoveryMode).toBeNull();
  });

  it("still records a prefix-commit when serving as capable", async () => {
    const loopCtx = new LoopTurnContext({
      taskHarness: { ...defaultTaskHarnessContext(), servingClass: "hosted" }
    });
    const { ctx } = makeCtx(loopCtx);
    const summary = await announce(
      ctx,
      [call("1", "workspace_replace", { path: "app.ts" })],
      [
        JSON.stringify({
          success: false,
          partial: true,
          path: "app.ts",
          edits_requested: 2,
          edits_applied: 1,
          failed_index: 1
        })
      ]
    );
    expect(summary?.successfulWrites.map((row) => row.path)).toEqual(["app.ts"]);
  });
});

describe("collectAndAnnounceWrites stale-write obligation", () => {
  it("clears the obligation when a write the tool accepted lands on the guarded path", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.qaGateState.anchorRecoveryRequired = true;
    loopCtx.qaGateState.anchorRecoveryPath = "src/app.ts";
    const { ctx } = makeCtx(loopCtx);
    const retired: string[] = [];
    (ctx.sink as { retireRunControl?: (key: string) => void }).retireRunControl = (key) =>
      retired.push(key);

    await announce(
      ctx,
      [
        call("1", "workspace_replace", {
          path: "src/app.ts",
          old_string: "a",
          new_string: "b"
        })
      ],
      ['{"success":true}']
    );

    expect(loopCtx.qaGateState.anchorRecoveryRequired).toBe(false);
    expect(loopCtx.qaGateState.anchorRecoveryPath).toBeUndefined();
    expect(retired).toContain("write-recovery");
  });

  it("keeps the obligation open when the accepted write lands elsewhere", async () => {
    const loopCtx = new LoopTurnContext();
    loopCtx.qaGateState.anchorRecoveryRequired = true;
    loopCtx.qaGateState.anchorRecoveryPath = "src/app.ts";
    const { ctx } = makeCtx(loopCtx);

    await announce(
      ctx,
      [call("1", "workspace_replace", { path: "src/other.ts", old_string: "a", new_string: "b" })],
      ['{"success":true}']
    );

    expect(loopCtx.qaGateState.anchorRecoveryRequired).toBe(true);
  });
});
