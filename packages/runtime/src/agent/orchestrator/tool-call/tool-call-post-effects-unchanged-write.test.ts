import { describe, expect, it, vi } from "vitest";

import { LoopGuard } from "../loop-guards.js";
import { LoopTurnContext } from "../loop-turn/loop-turn-context.js";
import {
  bookObservedToolWrites,
  collectAndAnnounceWrites
} from "./tool-call-post-effects-writes.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";

/**
 * A write that changed nothing is not a workspace mutation, whichever tool made
 * it. The live failure (2026-10-05): ten identical `create_spreadsheet` patch
 * calls each notched the repetition rings, so the repeat guard never fired.
 */

const PATH = "artifacts/documents/budget.xlsx";
const ARGS = JSON.stringify({
  path: PATH,
  mode: "patch",
  patch: [{ index: 0, sheet: { columns: ["A"], rows: [[1]] } }]
});

function spreadsheetCall(id: string) {
  return {
    id,
    type: "function" as const,
    function: { name: "create_spreadsheet", arguments: ARGS }
  };
}

function spreadsheetResult(unchanged: boolean): string {
  return JSON.stringify({
    success: true,
    path: PATH,
    writtenPaths: [PATH],
    format: "xlsx",
    status: "ok",
    ...(unchanged ? { unchanged: true } : {}),
    message: unchanged ? "Nothing changed." : `Created XLSX at ${PATH}.`
  });
}

function makeCtx(loopGuard: Pick<LoopGuard, "notchWorkspaceMutation">) {
  const loopCtx = new LoopTurnContext();
  const systemMessages: string[] = [];
  const ctx = {
    loopCtx,
    loopGuard,
    workspaceRoot: "/tmp",
    preferredEditFormat: "replace",
    isCodeMode: false,
    requestLoopRecovery: () => ({ allowed: true, attempt: 1 }),
    sink: {
      addSystemMessage: (content: string) => systemMessages.push(content)
    },
    regularCalls: [] as ReturnType<typeof spreadsheetCall>[],
    results: [] as Array<{ id: string; name: string; content: string }>
  } as unknown as PostEffectContext;
  return { ctx, loopCtx, systemMessages };
}

async function runWrite(ctx: PostEffectContext, id: string, unchanged: boolean) {
  const mutable = ctx as unknown as {
    regularCalls: ReturnType<typeof spreadsheetCall>[];
    results: Array<{ id: string; name: string; content: string }>;
  };
  mutable.regularCalls = [spreadsheetCall(id)];
  mutable.results = [{ id, name: "create_spreadsheet", content: spreadsheetResult(unchanged) }];
  bookObservedToolWrites(ctx);
  return { summary: collectAndAnnounceWrites(ctx), result: mutable.results[0]! };
}

describe("post-effects — writes that changed nothing", () => {
  it("a deliverable write that reports `unchanged` is no write and does not notch mutation", async () => {
    const notch = vi.fn();
    const { ctx, loopCtx, systemMessages } = makeCtx({ notchWorkspaceMutation: notch });

    const { summary, result } = await runWrite(ctx, "1", true);

    expect(summary).toBeNull();
    expect(notch).not.toHaveBeenCalled();
    expect(loopCtx.files.filesModifiedThisSession.has(PATH)).toBe(false);
    expect(systemMessages).toEqual([]);
    // The handler already explains itself — no replace-specific annotation on top.
    expect(result.content).toBe(spreadsheetResult(true));
  });

  it("the same deliverable write that changed content still notches", async () => {
    const notch = vi.fn();
    const { ctx, loopCtx } = makeCtx({ notchWorkspaceMutation: notch });

    const { summary } = await runWrite(ctx, "1", false);

    expect(summary?.successfulWrites).toEqual([{ path: PATH, tool: "create_spreadsheet" }]);
    expect(notch).toHaveBeenCalledTimes(1);
    expect(loopCtx.files.filesModifiedThisSession.has(PATH)).toBe(true);
  });

  it("identical deliverable writes that change nothing trip the existing repeat guard", async () => {
    const guard = new LoopGuard();
    const { ctx } = makeCtx(guard);
    const verdicts: Array<{ shouldWarn: boolean; shouldAbort: boolean; count: number }> = [];

    // The first call writes real content; every identical call after it changes nothing.
    for (let turn = 1; turn <= 4; turn++) {
      verdicts.push(guard.checkRepetition([spreadsheetCall(String(turn))]));
      await runWrite(ctx, String(turn), turn > 1);
    }

    // Turn 1 notched the ring (a real write); turns 2–4 are the same call three times.
    expect(verdicts.map((v) => v.count)).toEqual([1, 1, 2, 3]);
    expect(verdicts[2]?.shouldWarn).toBe(true);
    expect(verdicts[3]?.shouldAbort).toBe(true);
  });

  it("identical calls that DO change the file keep resetting the ring", async () => {
    const guard = new LoopGuard();
    const { ctx } = makeCtx(guard);
    const verdicts: boolean[] = [];
    for (let turn = 1; turn <= 4; turn++) {
      verdicts.push(guard.checkRepetition([spreadsheetCall(String(turn))]).shouldAbort);
      await runWrite(ctx, String(turn), false);
    }
    expect(verdicts).toEqual([false, false, false, false]);
  });
});

describe("post-effects — a call the user denied", () => {
  it("is not a saved write", async () => {
    const { ctx, loopCtx } = makeCtx({ notchWorkspaceMutation: vi.fn() });
    const mutable = ctx as unknown as {
      regularCalls: unknown[];
      results: Array<{ id: string; name: string; content: string }>;
    };
    mutable.regularCalls = [
      {
        id: "a1",
        type: "function",
        function: {
          name: "workspace_append",
          arguments: JSON.stringify({ path: "tests/regression.rs", content: "// t\n" })
        }
      }
    ];
    mutable.results = [
      {
        id: "a1",
        name: "workspace_append",
        content:
          "[permission denied by user] Do not repeat this call: continue another way, or ask the user what to do instead."
      }
    ];
    bookObservedToolWrites(ctx);
    expect(collectAndAnnounceWrites(ctx)).toBeNull();
    expect(loopCtx.files.appendFingerprintsByPath.size).toBe(0);
  });
});
