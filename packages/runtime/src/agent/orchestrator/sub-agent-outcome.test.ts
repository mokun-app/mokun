import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { AgentEventEmitter, type AnyAgentEvent } from "../events.js";
import {
  createSubAgentSession,
  runSubAgentSession,
  type SubAgentSession
} from "../sub-agent/sub-agent-executor.js";
import type { ToolDescriptor } from "../sub-agent/types.js";
import { SubAgentHandler } from "./sub-agent-handler.js";
import { subAgentOutcome, worstOutcome } from "./sub-agent-partial.js";
import { driveSubAgentRun, type SubAgentRunDrive } from "./sub-agent-run-drive.js";
import { formatRunReport } from "./sub-agent-run-report.js";

interface Turn {
  text?: string;
  calls?: Array<{ name: string; args: string }>;
}

const broken: Turn = { calls: [{ name: "workspace_read", args: "]]]" }] };
/** Enough broken calls in a row to spend the malformed-call budget. */
const abort = Array<Turn>(5).fill(broken);
const answer: Turn = { text: "The queued note is answered." };

function gateway(script: Turn[], onRequest: (index: number) => void = () => {}) {
  let requests = 0;
  return {
    async *streamChatCompletion() {
      onRequest(requests);
      const turn = script[requests++] ?? answer;
      const toolCalls = turn.calls?.map((call, index) => ({
        index,
        id: `call_${requests}_${index}`,
        type: "function",
        function: { name: call.name, arguments: call.args }
      }));
      const delta = {
        ...(turn.text ? { content: turn.text } : {}),
        ...(toolCalls ? { tool_calls: toolCalls } : {})
      };
      yield { choices: [{ index: 0, delta, finish_reason: null }] };
      yield { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] };
    }
  };
}

const modelForRole = async () => ({
  role: "subagent" as const,
  modelId: "qwen3-coder-30b-a3b",
  source: "default" as const
});

function repo(): string {
  const root = makeTempDirSync("sub-agent-outcome-");
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, stdio: "pipe" });
  git("init", "-q");
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.com");
  writeFileSync(path.join(root, "a.txt"), "committed\n");
  git("add", "-A");
  git("commit", "-q", "-m", "init");
  return root;
}

/** One spawned general agent driven like the handler drives it, and the report the parent gets. */
async function report(
  script: Turn[],
  options: {
    onRequest?: (index: number, session: SubAgentSession) => void;
    drive?: Partial<SubAgentRunDrive>;
    root?: string;
    /** The parent writes each file too, so the merge reports it instead of applying it. */
    conflicting?: true;
  } = {}
) {
  const root = options.root ?? makeTempDirSync("sub-agent-outcome-");
  const tool = (name: string): ToolDescriptor => ({
    name,
    description: name,
    parameters: { type: "object", properties: { path: { type: "string" } } },
    execute: async (raw) => {
      const file = (JSON.parse(raw) as { path: string }).path;
      if (name === "workspace_create") {
        writeFileSync(path.join(session.config.cwd!, file), "from the agent\n");
        if (options.conflicting) writeFileSync(path.join(root, file), "from the parent\n");
      }
      return JSON.stringify({ success: true, path: file });
    }
  });
  const session: SubAgentSession = createSubAgentSession({
    parentId: "parent",
    goal: "Look at the project",
    contextFiles: [],
    agentType: "general",
    cwd: root,
    parentTools: [tool("workspace_read"), tool("workspace_create")],
    gateway: gateway(script, (index) => options.onRequest?.(index, session)) as never,
    modelForRole
  });
  const { result } = await driveSubAgentRun({
    session,
    run: () => runSubAgentSession(session),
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

describe("an aborted sub-agent run stays partial", () => {
  it("when a queued message continues it", async () => {
    const { result, outcome, text } = await report(abort, {
      onRequest: (index, session) => {
        // Queued while the turn that spends the budget streams: a new pass.
        if (index === abort.length - 1) session.inbox.push("One more thing.");
      }
    });
    expect(result.completedNaturally).toBe(true);
    expect(result.output).not.toContain("sub-agent aborted");
    expect(result.stoppedBy).toBe("subAgentMalformedCall");
    expect(outcome).toBe("partial");
    expect(text).toContain("returned partial or interrupted result");
    expect(text).toContain("The queued note is answered.");
  });

  it("when a blocking stop hook continues it", async () => {
    let rounds = 0;
    const { result, outcome } = await report(abort, {
      drive: {
        hookRunner: {
          run: async () => ({ blocked: rounds++ === 0, reason: "Not finished.", notRun: [] })
        } as never
      }
    });
    expect(result.completedNaturally).toBe(true);
    expect(outcome).toBe("partial");
  });

  it("when the output cap cuts the marker off", async () => {
    const long: Turn = {
      text: "Finding. ".repeat(7_000),
      calls: [{ name: "workspace_read", args: '{"path":"a.txt"}' }]
    };
    const { result, outcome } = await report([long, ...abort]);
    expect(result.output).toContain("[result text capped for parent]");
    expect(result.output).not.toContain("sub-agent aborted");
    expect(outcome).toBe("partial");
  });

  it("when a long merge note follows the marker", async () => {
    const root = repo();
    const writes: Turn = {
      calls: Array.from({ length: 60 }, (_, i) => ({
        name: "workspace_create",
        args: JSON.stringify({ path: `a-rather-long-file-name-for-the-note-${i}.txt` })
      }))
    };
    const { result, outcome } = await report([writes, ...abort], {
      root,
      conflicting: true,
      drive: { worktreeMerge: {} }
    });
    expect(result.output.slice(-2_000)).not.toContain("sub-agent aborted");
    expect(result.output).toContain("sub-agent aborted");
    expect(outcome).toBe("partial");
  });

  it("but a run that finishes by itself is complete, whatever its text quotes", async () => {
    const { result, outcome } = await report([
      { text: "The log ends with [sub-agent aborted by parent]. Reached maximum turn limit." }
    ]);
    expect(result.stoppedBy).toBeUndefined();
    expect(outcome).toBe("completed");
  });
});

describe("outcome from the run's structured end", () => {
  it("calls an error the last pass ended on failed, and a recovered one partial", () => {
    expect(subAgentOutcome({ stoppedBy: "error", completedNaturally: false })).toBe("failed");
    expect(subAgentOutcome({ stoppedBy: "error", completedNaturally: true })).toBe("partial");
    expect(subAgentOutcome({ stoppedBy: "turnLimit", completedNaturally: false })).toBe("partial");
    expect(worstOutcome(["completed", "partial", undefined])).toBe("partial");
    expect(worstOutcome(["partial", "failed"])).toBe("failed");
  });

  it("reaches the client and the parent through the handler", async () => {
    const emitter = new AgentEventEmitter();
    const events: AnyAgentEvent[] = [];
    emitter.on((event) => events.push(event));
    const handler = new SubAgentHandler(
      "parent",
      emitter,
      gateway([...abort]) as never,
      modelForRole,
      [],
      makeTempDirSync("sub-agent-outcome-")
    );
    const spawn: ProviderToolCall = {
      id: "spawn-1",
      type: "function",
      function: {
        name: "spawn_subagent",
        arguments: JSON.stringify({ prompt: "Look", agent_type: "explore", background: true })
      }
    };
    await handler.handleSpawnSubAgent(spawn);
    await expect.poll(() => events.some((event) => event.type === "child_finished")).toBe(true);
    expect(events.find((event) => event.type === "child_finished")).toMatchObject({
      outcome: "partial"
    });
    expect(handler.takeBackgroundReports()).toMatchObject([{ outcome: "partial" }]);
  });
});
