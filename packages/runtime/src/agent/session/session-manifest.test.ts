import { describe, expect, it } from "vitest";

import { LoopTurnContext } from "../orchestrator/loop-turn/loop-turn-context.js";
import { formatSessionContextTail, resolveSessionContextTail } from "./session-manifest.js";
import {
  noteSessionFileWrite,
  noteSessionRunStarted,
  registerActiveSessionWriteScope,
  resetSessionWriteConflictRegistryForTests
} from "../../tools/workspace-write/session-write-conflict.js";
import { ToolRegistry } from "../tool-registry.js";

describe("formatSessionContextTail", () => {
  it("says nothing on a fresh tree with no open todos", () => {
    const ctx = new LoopTurnContext();
    ctx.filesModifiedThisSession.set("src/a.ts", "workspace_replace");
    ctx.taskHarness.occupancy = "sparse";
    expect(formatSessionContextTail(ctx, { todoPendingCount: 0 })).toBeUndefined();
  });

  it("states an existing tree once, without counters", () => {
    const ctx = new LoopTurnContext();
    ctx.taskHarness.occupancy = "existing";
    expect(formatSessionContextTail(ctx)).toBe(
      "## SESSION CONTEXT (harness)\n[WORKSPACE OCCUPANCY] existing project: build on its structure, do not scaffold a new one."
    );
  });

  it("is byte-identical while files change and verify evidence arrives", () => {
    const ctx = new LoopTurnContext();
    ctx.taskHarness.occupancy = "existing";
    const before = formatSessionContextTail(ctx, { todoPendingCount: 2 });
    for (let turn = 0; turn < 9; turn++) ctx.output.beginTurn();
    ctx.filesModifiedThisSession.set("sum-range.js", "workspace_replace");
    ctx.evidenceLedger.append({
      checkId: "workspace_verify_project",
      checkVersion: "1",
      subject: ["sum-range.js"],
      outcome: "pass",
      summary: "clean",
      at: 1,
      identity: { subjectHashes: {}, checkArgsHash: "a", epoch: "workspace" }
    });
    expect(formatSessionContextTail(ctx, { todoPendingCount: 5 })).toBe(before);
    expect(before).toContain("todos: pending");
  });

  it("names this session's scratch folder and the peers in its checkout", () => {
    const ctx = new LoopTurnContext();
    ctx.taskHarness.occupancy = "sparse";
    const tail = formatSessionContextTail(ctx, {
      sessionId: "3f2a9c1e-77aa-4b1e-9d00-123456789abc",
      peers: [
        { sessionId: "b8d4e2f0-1111-2222-3333-444455556666", paths: ["src/rating.py"] },
        { sessionId: "c0ffee00-aaaa-bbbb-cccc-ddddeeeeffff", paths: [] }
      ]
    });
    expect(tail).toBe(
      [
        "## SESSION CONTEXT (harness)",
        "scratch: `.mokun/tmp/3f2a9c1e/` is this session's own scratch folder, cleared when the chat closes (no need to delete it); other sessions share `.mokun/tmp/`.",
        "[PARALLEL SESSION] another live session (id `b8d4e2f0-1111-2222-3333-444455556666`) works in this same checkout; files it changed: `src/rating.py`.",
        "[PARALLEL SESSION] another live session (id `c0ffee00-aaaa-bbbb-cccc-ddddeeeeffff`) works in this same checkout; it has not changed files yet."
      ].join("\n")
    );
  });

  it("says once how to reach the peers, naming only the session tools on the wire", () => {
    const peers = [
      { sessionId: "b8d4e2f0-1111-2222-3333-444455556666", paths: ["src/rating.py"] },
      { sessionId: "c0ffee00-aaaa-bbbb-cccc-ddddeeeeffff", paths: [] }
    ];
    const both = formatSessionContextTail(new LoopTurnContext(), {
      peers,
      sessionTools: new Set(["send_session_message", "read_session"])
    })!;
    expect(both.match(/reach it:/g)).toHaveLength(1);
    expect(both).toContain(
      "send_session_message to its id when its change breaks your build or tests"
    );
    expect(both).toContain("read_session with its id");
    const readOnly = formatSessionContextTail(new LoopTurnContext(), {
      peers,
      sessionTools: new Set(["read_session"])
    })!;
    expect(readOnly).not.toContain("send_session_message");
    expect(formatSessionContextTail(new LoopTurnContext(), { peers })).not.toContain("reach it:");
    expect(
      formatSessionContextTail(new LoopTurnContext(), {
        sessionTools: new Set(["send_session_message"])
      })
    ).not.toContain("reach it:");
  });

  it("caps a peer's file list with a count", () => {
    const paths = Array.from({ length: 11 }, (_, index) => `src/m${index}.py`);
    const tail = formatSessionContextTail(new LoopTurnContext(), {
      peers: [{ sessionId: "b8d4e2f0", paths }]
    });
    expect(tail).toContain("`src/m7.py` and 3 more.");
    expect(tail).not.toContain("src/m8.py");
  });

  it("reads the peers once per submit, so their later writes do not move the tail", () => {
    resetSessionWriteConflictRegistryForTests();
    const root = "/tmp/bench/project";
    for (const sessionId of ["self-session", "peer-session"]) {
      registerActiveSessionWriteScope({ sessionId, repoRoot: root, effectiveRoot: root });
      noteSessionRunStarted(sessionId);
    }
    const ctx = new LoopTurnContext({
      workplanScope: { workspaceRoot: root, sessionId: "self-session" }
    });
    const host = { registry: new ToolRegistry() };
    const first = resolveSessionContextTail(ctx, host);
    noteSessionFileWrite({
      sessionId: "peer-session",
      repoRoot: root,
      effectiveRoot: root,
      filePath: "src/late.py"
    });
    expect(resolveSessionContextTail(ctx, host)).toBe(first);
    expect(first).toContain(
      "(id `peer-session`) works in this same checkout; it has not changed files yet."
    );
    resetSessionWriteConflictRegistryForTests();
  });

  it("adds a session that starts after this run began", () => {
    resetSessionWriteConflictRegistryForTests();
    const root = "/tmp/bench/project";
    registerActiveSessionWriteScope({
      sessionId: "self-session",
      repoRoot: root,
      effectiveRoot: root
    });
    noteSessionRunStarted("self-session");
    const ctx = new LoopTurnContext({
      workplanScope: { workspaceRoot: root, sessionId: "self-session" }
    });
    const host = { registry: new ToolRegistry() };
    expect(resolveSessionContextTail(ctx, host)).not.toContain("[PARALLEL SESSION]");
    registerActiveSessionWriteScope({
      sessionId: "late-session",
      repoRoot: root,
      effectiveRoot: root
    });
    noteSessionRunStarted("late-session");
    expect(resolveSessionContextTail(ctx, host)).toContain("(id `late-session`)");
    resetSessionWriteConflictRegistryForTests();
  });
});
