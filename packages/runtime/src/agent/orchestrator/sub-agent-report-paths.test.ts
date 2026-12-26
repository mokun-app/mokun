import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { ProviderStreamError } from "../../provider/openai-error-mapping.js";
import { AgentEventEmitter, type AnyAgentEvent } from "../events.js";
import { UntrustedContentLedger } from "../provenance/untrusted-content-ledger.js";
import type { RecoveryEvent } from "../turn/run/recovery-event.js";
import { runSubAgentSession } from "../sub-agent/sub-agent-executor.js";
import {
  report,
  scriptedSession,
  times,
  type Turn
} from "../sub-agent/sub-agent-scripted-test-support.js";
import type { ToolDescriptor } from "../sub-agent/types.js";
import { deliverBackgroundSubAgentReports } from "./phases/execute-tools-subagents.js";
import { driveSubAgentRun, type SubAgentRunDrive } from "./sub-agent-run-drive.js";
import { SubAgentHandler } from "./sub-agent-handler.js";
import { formatRunReport } from "./sub-agent-run-report.js";
import { SubAgentResultCompactor } from "./sub-agent-results.js";
import { processSubAgentSpawnTurn } from "./sub-agent-spawn-turn.js";

const PARTIAL = "returned partial or interrupted result";
const broken: Turn = { calls: [{ name: "workspace_read", args: "]]]" }] };
/** Enough broken calls in a row to spend the malformed-call budget. */
const abort = times(broken, 5);
const read: Turn = { calls: [{ name: "workspace_read", args: '{"path":"a.txt"}' }] };

/** A run driven as the handler drives it, with a message queued during `queueAt`. */
async function driven(
  script: Turn[],
  options: { queueAt?: number; maxTurns?: number; drive?: Partial<SubAgentRunDrive> } = {}
) {
  const { session, requests, root } = scriptedSession(
    script,
    options.maxTurns ? { maxTurns: options.maxTurns } : {}
  );
  const { result } = await driveSubAgentRun({
    session,
    run: () =>
      runSubAgentSession(session, (event) => {
        if (event.kind === "turn" && requests.length === options.queueAt) {
          session.inbox.push("One more thing.");
        }
      }),
    worker: { id: session.state.id, name: session.state.name },
    abortSignal: new AbortController().signal,
    workspaceRoot: root,
    sessionKey: "chat-1",
    hookRunner: undefined,
    worktreeMerge: undefined,
    ...options.drive
  });
  return { result, ...formatRunReport(session, result) };
}

describe("a report of a run a later pass continued", () => {
  it("names what stopped the earlier pass and keeps its work beside the last answer", async () => {
    const worked: Turn = { ...read, text: "Found the loop in src/a.ts." };
    const { text, outcome } = await driven([worked, ...abort], { queueAt: 6 });
    expect(outcome).toBe("partial");
    const work = text.indexOf("Found the loop in src/a.ts.");
    const why = text.indexOf("[sub-agent aborted after repeated malformed tool calls]");
    expect(work).toBeGreaterThan(-1);
    expect(why).toBeGreaterThan(work);
    expect(text.indexOf(report.text!)).toBeGreaterThan(why);
    expect(new SubAgentResultCompactor().compact(text, outcome)).toContain(
      "[sub-agent aborted after repeated malformed tool calls]"
    );
  });

  it("still names it when the output cap had cut it off", async () => {
    const long: Turn = { ...read, text: "Finding. ".repeat(7_000) };
    const { result, text } = await driven([long, ...abort], { queueAt: 6 });
    expect(result.stoppedPasses?.[0]?.output).not.toContain("sub-agent aborted");
    expect(text).toContain("[sub-agent aborted after repeated malformed tool calls]");
    expect(new SubAgentResultCompactor().compact(text, "partial")).toContain(report.text);
  });

  it("names a spent turn limit", async () => {
    // Two turns, then the report turn the spent budget leaves; the message arrives there.
    const { text } = await driven([read, read, { text: "Half done." }], {
      queueAt: 3,
      maxTurns: 2
    });
    expect(text).toContain("Half done.");
    expect(text).toContain("[Reached maximum turn limit (2)");
  });
});

const spawn = (args: Record<string, unknown>, id = "spawn-1"): ProviderToolCall => ({
  id,
  type: "function",
  function: {
    name: "spawn_subagent",
    arguments: JSON.stringify({ prompt: "Look", agent_type: "explore", ...args })
  }
});
const task = (args: Record<string, unknown>): ProviderToolCall => ({
  id: "task-1",
  type: "function",
  function: { name: "subagent_task", arguments: JSON.stringify(args) }
});

/** A handler whose sub-agents answer from `script`, one turn per request in order. */
function handlerOf(script: Array<Turn | Error>, hooks?: SubAgentHandler["hookRunner"]) {
  const emitter = new AgentEventEmitter();
  const events: AnyAgentEvent[] = [];
  emitter.on((event) => events.push(event));
  let requests = 0;
  const gateway = {
    async *streamChatCompletion() {
      const turn = script[requests++] ?? report;
      if (turn instanceof Error) throw turn;
      const toolCalls = turn.calls?.map((made, index) => ({
        index,
        id: `call_${requests}_${index}`,
        type: "function",
        function: { name: made.name, arguments: made.args }
      }));
      const delta = toolCalls ? { tool_calls: toolCalls } : { content: turn.text };
      yield { choices: [{ index: 0, delta, finish_reason: null }] };
      yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
    }
  };
  const tools: ToolDescriptor[] = [
    { name: "workspace_read", description: "read", parameters: {}, execute: async () => "ok" }
  ];
  const handler = new SubAgentHandler(
    "parent",
    emitter,
    gateway as never,
    async () => ({ role: "subagent", modelId: "qwen3-coder-30b-a3b", source: "default" }),
    tools,
    makeTempDirSync("sub-agent-report-paths-")
  );
  handler.hookRunner = hooks;
  const finished = (count: number) =>
    expect.poll(() => events.filter((e) => e.type === "child_finished").length).toBe(count);
  return { handler, events, finished };
}

const headerOf = (text: string): string => new SubAgentResultCompactor().compact(text, "partial");

describe("reports handed over together show the worst outcome", () => {
  it("when an unseen report rides along with a resumed run that stopped", async () => {
    const { handler, finished } = handlerOf([{ text: "First done." }, ...abort]);
    await handler.handleSpawnSubAgent(spawn({ background: true }));
    await finished(1);
    const agent = handler.pendingBackground()[0]!.id;
    const resumed = await handler.handleSubAgentTask(
      task({ action: "message", agent_id: agent, message: "More.", background: false })
    );
    expect(resumed.outcome).toBe("partial");
    expect(headerOf(resumed.output).split("\n")[0]).toContain(PARTIAL);
    expect(resumed.output).toContain("First done.");
  });

  it("when one wait collects a finished and a stopped agent", async () => {
    const { handler, finished } = handlerOf([{ text: "First done." }, ...abort]);
    await handler.handleSpawnSubAgent(spawn({ background: true }));
    await finished(1);
    await handler.handleSpawnSubAgent(spawn({ background: true }, "spawn-2"));
    await finished(2);
    const waited = await handler.handleSubAgentTask(task({ action: "wait" }));
    expect(waited.outcome).toBe("partial");
    expect(headerOf(waited.output).split("\n")[0]).toContain(PARTIAL);
  });

  it("states a run failed when its drive threw", async () => {
    const { handler, events } = handlerOf([{ text: "Done." }], {
      preToolUse: async (made: ProviderToolCall) => ({ call: made }),
      discard: () => {},
      run: async () => {
        throw new Error("hook crashed");
      }
    } as never);
    const result = await handler.handleSpawnSubAgent(spawn({}));
    expect(result.outcome).toBe("failed");
    expect(events.find((e) => e.type === "child_finished")).toMatchObject({ outcome: "failed" });
  });

  it("calls a run cancelled before it started partial", async () => {
    const abort = new AbortController();
    abort.abort();
    const { handler } = handlerOf([]);
    const result = await handler.handleSpawnSubAgent(spawn({}), { abortSignal: abort.signal });
    expect(result.outcome).toBe("partial");
  });

  it("records a refused output by its code, not its message", async () => {
    const refusal = new ProviderStreamError("repeated parameter path /home/x/secret", {
      code: "invalid_model_output"
    });
    const { handler } = handlerOf([refusal]);
    const recorded: RecoveryEvent[] = [];
    handler.runObserver = { recordRecovery: (event) => recorded.push(event) };
    await handler.handleSpawnSubAgent(spawn({}));
    expect(recorded).toMatchObject([
      { causeCode: "provider_rejected_model_output", allowed: true, attempt: 1 }
    ]);
    expect(recorded[0]!.cause).toContain("invalid_model_output");
    expect(recorded[0]!.subject).toMatch(/^sub-agent model output \(.+\)$/);
    expect(JSON.stringify(recorded)).not.toContain("secret");
  });
});

describe("the spawn turn and the background notice read the outcome", () => {
  const noteFirst = { output: "Sub-agent Kern already reported.", isReport: true };

  async function spawnTurn(outcomes: Array<"completed" | "partial">) {
    const messages: Array<{ role: string; content?: string }> = [];
    let next = 0;
    await processSubAgentSpawnTurn({
      orchestratorId: "parent",
      workspaceRoot: makeTempDirSync("sub-agent-report-paths-"),
      role: "main",
      abortSignal: new AbortController().signal,
      spawnCalls: outcomes.map((_, i) => spawn({}, `spawn-${i}`)),
      eventEmitter: { emit: () => undefined } as never,
      history: {
        addMessage: (message: { role: string; content?: string }) => messages.push(message),
        getSummary: async () => ""
      } as never,
      subAgentHandler: {
        handleSpawnSubAgent: async () => ({
          ...noteFirst,
          outcome: outcomes[next++]!,
          filesWritten: []
        })
      } as never,
      subAgentResultCompactor: new SubAgentResultCompactor(),
      filesCreatedBySubAgents: new Set<string>(),
      filesModifiedThisSession: new Map<string, string>(),
      getHistory: () => []
    });
    return messages.map((m) => m.content ?? "");
  }

  it("calls a batch complete only when every report is", async () => {
    expect((await spawnTurn(["completed", "completed"])).at(-1)).toContain(
      '"class":"subagent_batch_complete"'
    );
    const mixed = await spawnTurn(["completed", "partial"]);
    expect(mixed.join("\n")).not.toContain("subagent_batch_complete");
    expect(mixed[1]).toContain(PARTIAL);
  });

  it("labels a background notice with its outcome", async () => {
    const notices: string[] = [];
    await deliverBackgroundSubAgentReports(
      {
        history: { addSystemNoticeOnce: (text: string) => notices.push(text) } as never,
        subAgentHandler: {
          takeBackgroundReports: () => [
            {
              agentId: "Kern",
              name: "Kern",
              report: noteFirst.output,
              outcome: "partial" as const,
              filesWritten: []
            }
          ]
        } as never,
        untrustedContentLedger: new UntrustedContentLedger(),
        _filesCreatedBySubAgents: new Set<string>(),
        subAgentResultCompactor: new SubAgentResultCompactor()
      },
      {
        loopCtx: {
          files: {
            filesModifiedThisSession: new Map<string, string>(),
            fileWriteGenerations: new Map<string, number>()
          },
          verify: { noteWorkspaceChanged: () => {} },
          flushEvidence: async () => {}
        }
      } as never
    );
    expect(notices[0]).toContain(PARTIAL);
  });
});
