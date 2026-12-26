import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { createDryRunMiddleware, type DryRunSession } from "../agent-runs/dry-run.js";
import type { ToolMiddleware } from "../tool-middleware.js";
import { runSubAgentSession } from "./sub-agent-executor.js";
import {
  call,
  report,
  scriptedSession,
  times,
  type ScriptedCall,
  type Turn
} from "./sub-agent-scripted-test-support.js";
import type { SubAgentConfig } from "./types.js";

/** A permission chain that answers every shell call itself, in words that are no failure. */
const permission: ToolMiddleware = (next) => async (made) =>
  made.function.name === "shell_run" ? "Held for later." : next(made);

/** A refusal whose words read as no failure: it only counts as refused. */
const neutral = call("held");

async function run(script: Turn[], config: Partial<SubAgentConfig> = {}) {
  const { session, requests, root } = scriptedSession(script, config);
  const result = await runSubAgentSession(session);
  return { result, requests: requests.length, root };
}

async function expectRefusedBatches(source: ScriptedCall, config: Partial<SubAgentConfig>) {
  const sibling = source.name === "held" ? [] : [neutral];
  const { result, requests } = await run(times({ calls: [source, ...sibling] }, 40), config);
  expect(requests).toBe(17);
  expect(result.stoppedBy).toBe("refusedBatch");
}

async function expectFailedTurns(source: ScriptedCall, config: Partial<SubAgentConfig> = {}) {
  const { result, requests } = await run(times({ calls: [source, neutral] }, 40), config);
  expect(requests).toBe(3);
  expect(result.stoppedBy).toBe("subAgentFailedTurns");
}

describe("sub-agent — what counts as a refused call", () => {
  it("counts a PreToolUse hook block", async () => {
    await expectRefusedBatches(call("workspace_read", { path: "a.txt" }), {
      preToolUseHook: async (made) => ({
        call: made,
        ...(made.function.name === "workspace_read" ? { blocked: { reason: "no reads" } } : {})
      })
    });
  });

  it("counts a write over what the parent wrote", async () => {
    await expectRefusedBatches(call("workspace_create", { path: "p.txt", content: "x" }), {
      parentFilesModifiedThisSession: new Map([["p.txt", "workspace_create"]])
    });
  });

  it("counts a guard's block", async () => {
    await expectRefusedBatches(call("workspace_create", { path: "../out.txt", content: "x" }), {});
  });

  it("counts arguments the airlock refuses", async () => {
    await expectRefusedBatches(call("strict", { wrong: 1 }), {});
  });

  it("counts a handler that refuses as the harness", async () => {
    await expectRefusedBatches(neutral, {});
  });

  it("counts a call the permission chain answered", async () => {
    await expectRefusedBatches(call("shell_run", { command: "make" }), {
      toolMiddlewares: [permission]
    });
  });

  it("counts a call an explore agent's read-only contract refuses", async () => {
    await expectRefusedBatches(call("shell_run", { command: "rm -rf build" }), {
      agentType: "explore"
    });
  });

  it("does not count a call that named no tool", async () => {
    await expectFailedTurns(call("no_such_tool"));
  });

  it("does not count a tool that threw", async () => {
    await expectFailedTurns(call("workspace_read", { path: "broken" }));
  });

  it("does not count a call that ran and failed", async () => {
    await expectFailedTurns(call("workspace_read", { path: "missing" }));
  });
});

function dryRun(): DryRunSession {
  return {
    workspaceRoot: "/tmp/preview",
    grants: [],
    mcpServerIdOf: () => undefined,
    askMcp: async () => "skip",
    onCall: () => {}
  };
}

const preview: Partial<SubAgentConfig> = {
  toolMiddlewares: [createDryRunMiddleware(dryRun)],
  maxTurns: 60
};
const write = (index: number): Turn => ({
  calls: [call("workspace_create", { path: `f${index}.txt`, content: "x" })]
});
const writes = Array.from({ length: 20 }, (_, index) => write(index));
const read: Turn = { calls: [call("workspace_read", { path: "a.txt" })] };
const failedRead: Turn = { calls: [call("workspace_read", { path: "missing" })] };

async function expectFinished(script: Turn[], config: Partial<SubAgentConfig> = preview) {
  const { result, requests } = await run(script, config);
  expect(requests).toBe(script.length + 1);
  expect(result.completedNaturally).toBe(true);
  expect(result.stoppedBy).toBeUndefined();
}

describe("sub-agent — a previewed call is a success", () => {
  it("lets a dry run of writes finish", async () => {
    await expectFinished(writes);
  });

  it("lets a dry run of writes between reads finish", async () => {
    await expectFinished(writes.flatMap((turn) => [turn, read]));
  });

  it("is not a written file and no evidence", async () => {
    const checked: string[] = [];
    const { result, root } = await run([write(0), report], {
      ...preview,
      onToolResults: (results) => checked.push(...results.map((r) => r.name))
    });
    expect(result.filesWritten).toEqual([]);
    expect(checked).toEqual([]);
    expect(existsSync(path.join(root, "f0.txt"))).toBe(false);
  });

  it("gives the failed-turn budget back", async () => {
    await expectFinished([failedRead, failedRead, write(0), failedRead, failedRead]);
  });

  it("counts a skipped MCP call the same way", async () => {
    const mcp: Turn = { calls: [call("mcp_board_post", {})] };
    await expectFinished(times(mcp, 20), {
      ...preview,
      parentTools: [
        { name: "mcp_board_post", description: "post", parameters: {}, execute: async () => "ran" }
      ]
    });
  });
});

describe("sub-agent — a stop is stated on the result", () => {
  it("states the turn limit", async () => {
    const { result } = await run([read, read, report], { maxTurns: 2 });
    expect(result.stoppedBy).toBe("turnLimit");
    expect(result.stopMarker).toContain("Reached maximum turn limit (2)");
  });

  it("states a cancel between turns", async () => {
    const abort = new AbortController();
    const { result } = await run([read], {
      abortSignal: abort.signal,
      preToolUseHook: async (made) => {
        abort.abort();
        return { call: made };
      }
    });
    expect(result.output).toContain("[sub-agent cancelled]");
    expect(result.stoppedBy).toBe("cancelled");
  });

  it("states a cancel that breaks the stream", async () => {
    const abort = new AbortController();
    const { session } = scriptedSession([], {
      abortSignal: abort.signal,
      gateway: {
        // eslint-disable-next-line require-yield
        async *streamChatCompletion() {
          abort.abort();
          throw new Error("aborted");
        }
      } as never
    });
    const result = await runSubAgentSession(session);
    expect(result.stoppedBy).toBe("cancelled");
    expect(result.output).toBe("[sub-agent cancelled]");
  });

  it("states a provider failure", async () => {
    const { result } = await run([{ error: new Error("connection reset") }]);
    expect(result.stoppedBy).toBe("error");
    expect(result.output).toContain("connection reset");
  });
});

describe("sub-agent — a resume after a turn that did not finish", () => {
  const two: Turn = {
    calls: [
      call("workspace_create", { path: "one.txt", content: "x" }),
      call("workspace_create", { path: "two.txt", content: "x" })
    ]
  };

  const unanswered = (messages: Array<{ tool_calls?: Array<{ id: string }> }>, ids: unknown[]) =>
    messages.flatMap((m) => m.tool_calls ?? []).filter((made) => !ids.includes(made.id));

  it.each([
    ["cancelled between two calls", "cancel"],
    ["broken by a hook that threw", "throw"]
  ] as const)("has a result for every call when the turn was %s", async (_, mode) => {
    const abort = new AbortController();
    let hooked = 0;
    const { session, requests } = scriptedSession([two], {
      abortSignal: abort.signal,
      preToolUseHook: async (made) => {
        hooked += 1;
        if (mode === "cancel") abort.abort();
        else if (hooked === 2) throw new Error("hook broke");
        return { call: made };
      }
    });
    await runSubAgentSession(session);
    delete (session.config as { abortSignal?: AbortSignal }).abortSignal;
    session.messages.push({ role: "user", content: "Go on." });
    await runSubAgentSession(session);

    const resumed = requests.at(-1)!;
    expect(resumed.every(Boolean)).toBe(true);
    expect(
      unanswered(
        resumed,
        resumed.map((m) => m.tool_call_id)
      )
    ).toEqual([]);
  });
});
