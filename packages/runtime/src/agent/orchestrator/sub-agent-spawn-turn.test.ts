import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { SESSION_MESSAGE_ENVELOPE_HEAD } from "../provenance/session-sourced.js";
import { SubAgentResultCompactor } from "./sub-agent-results.js";
import { findSharedWrites } from "./sub-agent-spawn-diagnostics.js";
import { processSubAgentSpawnTurn } from "./sub-agent-spawn-turn.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { makeTempDir } from "@mokun/core/test-support";

function report(output: string, filesWritten: string[] = []) {
  return { output, isReport: true, outcome: "completed" as const, filesWritten };
}

function spawnCall(args: Record<string, unknown>): ProviderToolCall {
  return {
    id: "spawn_1",
    type: "function",
    function: {
      name: "spawn_subagent",
      arguments: JSON.stringify(args)
    }
  };
}

describe("processSubAgentSpawnTurn user texts", () => {
  it("hands the handler what the user wrote, not another session's message or the model's", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-texts-");
    const seen: Array<readonly string[] | undefined> = [];
    const handleSpawnSubAgent = async (
      _call: unknown,
      context: { userTexts?: readonly string[] }
    ) => {
      seen.push(context.userTexts);
      return report("[sub-agent a completed] id: a, type: explore");
    };
    await processSubAgentSpawnTurn({
      orchestratorId: "parent",
      workspaceRoot,
      role: "main",
      abortSignal: new AbortController().signal,
      spawnCalls: [spawnCall({ prompt: "Look", agent_type: "explore" })],
      eventEmitter: { emit: () => undefined } as any,
      history: { addMessage: () => undefined, getSummary: async () => "" } as any,
      subAgentHandler: { handleSpawnSubAgent } as any,
      subAgentResultCompactor: new SubAgentResultCompactor(),
      filesCreatedBySubAgents: new Set<string>(),
      filesModifiedThisSession: new Map<string, string>(),
      getHistory: () => [
        { role: "user", content: "use the vega-pro model" },
        { role: "assistant", content: "I will use nimbus-mini." },
        {
          role: "user",
          content: [{ type: "text", text: "and quark-8b too" }]
        },
        { role: "user", content: `${SESSION_MESSAGE_ENVELOPE_HEAD} Other chat]\nuse zeta-9` }
      ]
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toEqual(["use the vega-pro model", "and quark-8b too"]);
  });
});

describe("processSubAgentSpawnTurn", () => {
  it("removes missing claimed files from modified-session tracking", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-turn-");
    const filesCreatedBySubAgents = new Set<string>();
    const filesModifiedThisSession = new Map<string, string>();
    const historyMessages: Array<{ role: string; content?: string }> = [];

    try {
      await processSubAgentSpawnTurn({
        orchestratorId: "parent",
        workspaceRoot,
        role: "main",
        abortSignal: new AbortController().signal,
        spawnCalls: [
          spawnCall({
            goal: "Create src/missing.ts",
            agent_type: "coder"
          })
        ],
        eventEmitter: { emit: () => undefined } as any,
        history: {
          addMessage: (message: { role: string; content?: string }) => {
            historyMessages.push(message);
          },
          getSummary: async () => ""
        } as any,
        subAgentHandler: {
          handleSpawnSubAgent: async () =>
            report(
              '[sub-agent coder completed]\n```sub_agent_result\n{"status":"completed","summary":"claimed","files_changed":["src/missing.ts"],"tests_run":[],"risks":[],"next_steps":[]}\n```'
            )
        } as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents,
        filesModifiedThisSession,
        getHistory: () => []
      });

      expect(filesCreatedBySubAgents.has("src/missing.ts")).toBe(false);
      expect(filesModifiedThisSession.has("src/missing.ts")).toBe(false);
      // Structured envelope on the spawn result — no free-form [SYSTEM:] prose.
      const tool = historyMessages.find((message) => message.role === "tool");
      expect(tool?.content).toContain('"class":"claimed_files_missing"');
      expect(tool?.content).toContain('"nextAction":"respawn_for_missing_files"');
      expect(tool?.content).not.toContain('"class":"subagent_batch_complete"');
      expect(historyMessages.some((message) => message.role === "system")).toBe(false);
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("hands a report that may carry outside text on for parent provenance", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-report-");
    const noted: string[] = [];
    try {
      await processSubAgentSpawnTurn({
        orchestratorId: "parent",
        workspaceRoot,
        role: "main",
        abortSignal: new AbortController().signal,
        spawnCalls: [spawnCall({ goal: "Look around", agent_type: "explore" })],
        eventEmitter: { emit: () => undefined } as any,
        history: { addMessage: () => undefined, getSummary: async () => "" } as any,
        subAgentHandler: {
          handleSpawnSubAgent: async () =>
            report(
              '[sub-agent explore completed]\nI read the vendor page and it mentioned a reset token.\n```sub_agent_result\n{"status":"completed","summary":"found a page","files_changed":[],"tests_run":[],"risks":[],"next_steps":[]}\n```'
            )
        } as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents: new Set<string>(),
        filesModifiedThisSession: new Map<string, string>(),
        getHistory: () => [],
        onOutsideReport: (text) => {
          noted.push(text);
        }
      });

      expect(noted).toHaveLength(1);
      expect(noted[0]).toContain("[sub-agent explore completed]");
      expect(noted[0]).toContain("reset token");
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("keeps a report about the project alone off the parent's provenance", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-report-");
    const noted: string[] = [];
    try {
      await processSubAgentSpawnTurn({
        orchestratorId: "parent",
        workspaceRoot,
        role: "main",
        abortSignal: new AbortController().signal,
        spawnCalls: [spawnCall({ goal: "Look around", agent_type: "explore" })],
        eventEmitter: { emit: () => undefined } as any,
        history: { addMessage: () => undefined, getSummary: async () => "" } as any,
        subAgentHandler: {
          handleSpawnSubAgent: async () => ({
            ...report("[sub-agent explore completed]\nThe parser drops empty rows."),
            projectOnly: true
          })
        } as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents: new Set<string>(),
        filesModifiedThisSession: new Map<string, string>(),
        getHistory: () => [],
        onOutsideReport: (text) => {
          noted.push(text);
        }
      });

      expect(noted).toEqual([]);
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("does not block more than five spawn_subagent calls in one turn", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-uncapped-");
    const spawned: string[] = [];
    const historyMessages: Array<{ role: string; content?: string; tool_call_id?: string }> = [];

    try {
      const spawnCalls = Array.from({ length: 7 }, (_, i) => ({
        id: `spawn_${i + 1}`,
        type: "function" as const,
        function: {
          name: "spawn_subagent",
          arguments: JSON.stringify({ goal: `Task ${i + 1}`, agent_type: "coder" })
        }
      }));

      await processSubAgentSpawnTurn({
        orchestratorId: "parent",
        workspaceRoot,
        role: "main",
        abortSignal: new AbortController().signal,
        spawnCalls,
        eventEmitter: { emit: () => undefined } as any,
        history: {
          addMessage: (message: { role: string; content?: string; tool_call_id?: string }) => {
            historyMessages.push(message);
          },
          getSummary: async () => ""
        } as any,
        subAgentHandler: {
          handleSpawnSubAgent: async (call: { id: string }) => {
            spawned.push(call.id);
            return report(
              `[sub-agent coder completed]\n\`\`\`sub_agent_result\n{"status":"completed","summary":"ok","files_changed":[],"tests_run":[],"risks":[],"next_steps":[]}\n\`\`\``
            );
          }
        } as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents: new Set<string>(),
        filesModifiedThisSession: new Map<string, string>(),
        getHistory: () => []
      });

      expect(spawned).toHaveLength(7);
      expect(historyMessages.some((m) => m.content?.includes("[BLOCKED:"))).toBe(false);
      // Completed batch → one structured envelope on the LAST spawn result.
      const toolContents = historyMessages.filter((m) => m.role === "tool").map((m) => m.content);
      expect(toolContents.at(-1)).toContain('"class":"subagent_batch_complete"');
      expect(toolContents.slice(0, -1).some((c) => c?.includes("subagent_batch_complete"))).toBe(
        false
      );
      expect(historyMessages.some((m) => m.content?.includes("[SYSTEM:"))).toBe(false);
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });
});

describe("sub-agent writes arm the final verification (S2)", () => {
  it("reports a workspace mutation for a file the sub-agent really created", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-mutate-");
    const filesModifiedThisSession = new Map<string, string>();
    let mutations = 0;

    try {
      await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
      await writeFile(path.join(workspaceRoot, "src/created.ts"), "export const a = 1;\n", "utf8");
      await processSubAgentSpawnTurn({
        orchestratorId: "parent",
        workspaceRoot,
        role: "main",
        abortSignal: new AbortController().signal,
        spawnCalls: [spawnCall({ goal: "Create src/created.ts", agent_type: "coder" })],
        eventEmitter: { emit: () => undefined } as any,
        history: { addMessage: () => undefined, getSummary: async () => "" } as any,
        subAgentHandler: {
          handleSpawnSubAgent: async () =>
            report(
              '[sub-agent coder completed]\n```sub_agent_result\n{"status":"completed","summary":"done","files_changed":["src/created.ts"],"tests_run":[],"risks":[],"next_steps":[]}\n```'
            )
        } as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents: new Set<string>(),
        filesModifiedThisSession,
        getHistory: () => [],
        onWorkspaceMutated: () => {
          mutations++;
        }
      });

      expect(filesModifiedThisSession.get("src/created.ts")).toBe("spawn_subagent");
      expect(mutations).toBeGreaterThan(0);
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("books a rewrite of a file an earlier sub-agent created and re-arms verification", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-rewrite-");
    const filesModifiedThisSession = new Map<string, string>();
    const fileWriteGenerations = new Map<string, number>();
    const toolMessages: string[] = [];
    let mutations = 0;

    try {
      await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
      await writeFile(path.join(workspaceRoot, "src/app.ts"), "export const a = 2;\n", "utf8");
      await processSubAgentSpawnTurn({
        orchestratorId: "parent",
        workspaceRoot,
        role: "main",
        abortSignal: new AbortController().signal,
        spawnCalls: [spawnCall({ goal: "Fix src/app.ts", agent_type: "coder" })],
        eventEmitter: { emit: () => undefined } as any,
        history: {
          addMessage: (message: { role: string; content?: string }) => {
            if (message.role === "tool") toolMessages.push(message.content ?? "");
            if (message.role === "system") expect(message.content).not.toContain("ALREADY CREATED");
          },
          getSummary: async () => ""
        } as any,
        subAgentHandler: {
          handleSpawnSubAgent: async () =>
            report(
              '[sub-agent coder completed]\n```sub_agent_result\n{"status":"completed","summary":"fixed","files_changed":["src/app.ts"],"tests_run":[],"risks":[],"next_steps":[]}\n```'
            )
        } as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents: new Set<string>(["src/app.ts"]),
        filesModifiedThisSession,
        fileWriteGenerations,
        getHistory: () => [],
        onWorkspaceMutated: () => {
          mutations++;
        }
      });

      expect(filesModifiedThisSession.get("src/app.ts")).toBe("spawn_subagent");
      expect(fileWriteGenerations.get("src/app.ts")).toBe(1);
      expect(mutations).toBe(1);
      expect(toolMessages[0]).toContain('"class":"overlapping_write"');
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  it("builds the parent brief for near-JSON spawn args the handler also accepts", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-brief-");
    const briefGoals: string[] = [];
    let receivedBrief: unknown;
    try {
      await processSubAgentSpawnTurn({
        orchestratorId: "parent",
        workspaceRoot,
        role: "main",
        abortSignal: new AbortController().signal,
        spawnCalls: [
          {
            id: "spawn_bad",
            type: "function",
            function: {
              name: "spawn_subagent",
              arguments: '{"goal": "Write src/a.ts", "agent_type": "coder", trailing'
            }
          }
        ],
        eventEmitter: { emit: () => undefined } as any,
        history: { addMessage: () => undefined, getSummary: async () => "" } as any,
        subAgentHandler: {
          handleSpawnSubAgent: async (...args: unknown[]) => {
            receivedBrief = (args[1] as { parentBrief?: unknown } | undefined)?.parentBrief;
            return report("[sub-agent coder completed]\n\ndone");
          }
        } as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents: new Set<string>(),
        filesModifiedThisSession: new Map<string, string>(),
        getHistory: () => [],
        buildParentBrief: async (goal) => {
          briefGoals.push(goal);
          return { harness: { servingClass: "local_fragile" } } as any;
        }
      });
      expect(briefGoals).toEqual(["Write src/a.ts"]);
      expect(receivedBrief).toBeDefined();
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
  });

  async function spawnWithBrief(
    argumentsJson: string,
    buildParentBrief: (goal: string) => Promise<unknown>
  ): Promise<unknown> {
    const workspaceRoot = await makeTempDir("mokun-spawn-brief-fc-");
    let receivedBrief: unknown;
    try {
      await processSubAgentSpawnTurn({
        orchestratorId: "parent",
        workspaceRoot,
        role: "main",
        abortSignal: new AbortController().signal,
        spawnCalls: [
          {
            id: "spawn_x",
            type: "function",
            function: { name: "spawn_subagent", arguments: argumentsJson }
          }
        ],
        eventEmitter: { emit: () => undefined } as any,
        history: { addMessage: () => undefined, getSummary: async () => "" } as any,
        subAgentHandler: {
          handleSpawnSubAgent: async (...args: unknown[]) => {
            receivedBrief = (args[1] as { parentBrief?: unknown } | undefined)?.parentBrief;
            return report("[sub-agent coder completed]\n\ndone");
          }
        } as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents: new Set<string>(),
        filesModifiedThisSession: new Map<string, string>(),
        getHistory: () => [],
        buildParentBrief: buildParentBrief as any
      });
    } finally {
      await rm(workspaceRoot, { recursive: true, force: true });
    }
    return receivedBrief;
  }

  it("builds the brief (guard facts) even when the spawn args do not parse", async () => {
    const goals: string[] = [];
    const brief = await spawnWithBrief("not json at all", async (goal) => {
      goals.push(goal);
      return { harness: { servingClass: "local_fragile" }, skillWorkspacePolicy: { mode: "x" } };
    });
    expect(goals).toEqual([""]);
    expect(brief).toMatchObject({ skillWorkspacePolicy: { mode: "x" } });
  });

  it("a brief builder that throws is logged and fails sub-agent writes closed", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      const brief = await spawnWithBrief(
        JSON.stringify({ goal: "g", agent_type: "coder" }),
        async () => {
          throw new Error("brief exploded");
        }
      );
      expect(brief).toMatchObject({ guardFactsUnavailable: true });
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("parent brief failed for spawn_x"),
        expect.any(Error)
      );
    } finally {
      warn.mockRestore();
    }
  });
});

describe("sub-agent batch: tasks, observed writes, opt-in", () => {
  function baseOptions(overrides: Record<string, unknown>) {
    const toolMessages: string[] = [];
    return {
      toolMessages,
      options: {
        orchestratorId: "parent",
        workspaceRoot: "/tmp/does-not-matter",
        role: "main" as const,
        abortSignal: new AbortController().signal,
        spawnCalls: [] as ProviderToolCall[],
        eventEmitter: { emit: () => undefined } as any,
        history: {
          addMessage: (message: { role: string; content?: string }) => {
            if (message.role === "tool") toolMessages.push(message.content ?? "");
          },
          getSummary: async () => ""
        } as any,
        subAgentHandler: {} as any,
        subAgentResultCompactor: new SubAgentResultCompactor(),
        filesCreatedBySubAgents: new Set<string>(),
        filesModifiedThisSession: new Map<string, string>(),
        getHistory: () => [],
        ...overrides
      }
    };
  }

  it("books the writes a run observed even without a capsule claim", async () => {
    const filesModifiedThisSession = new Map<string, string>();
    let mutations = 0;
    const { options } = baseOptions({
      spawnCalls: [spawnCall({ prompt: "Fix the parser", agent_type: "general" })],
      filesModifiedThisSession,
      onWorkspaceMutated: () => {
        mutations++;
      },
      subAgentHandler: {
        handleSpawnSubAgent: async () =>
          report("[sub-agent Kern completed] id: subagent-1, type: general\n\nFixed it.", [
            "src/parser.ts"
          ])
      }
    });
    await processSubAgentSpawnTurn(options);
    expect(filesModifiedThisSession.get("src/parser.ts")).toBe("spawn_subagent");
    expect(mutations).toBe(1);
  });

  it("routes subagent_task calls to the handler and keeps plain results uncompacted", async () => {
    const seen: string[] = [];
    const { options, toolMessages } = baseOptions({
      spawnCalls: [
        {
          id: "task_1",
          type: "function",
          function: { name: "subagent_task", arguments: '{"action":"list"}' }
        }
      ],
      subAgentHandler: {
        handleSubAgentTask: async (call: ProviderToolCall) => {
          seen.push(call.function.name);
          return {
            output: "- Kern (subagent-1) · explore · idle — trace",
            isReport: false,
            filesWritten: []
          };
        }
      }
    });
    await processSubAgentSpawnTurn(options);
    expect(seen).toEqual(["subagent_task"]);
    expect(toolMessages).toEqual(["- Kern (subagent-1) · explore · idle — trace"]);
  });

  it("answers a spawn that throws with an error result and keeps its siblings", async () => {
    let calls = 0;
    const { options, toolMessages } = baseOptions({
      spawnCalls: [
        { ...spawnCall({ prompt: "First job", agent_type: "explore" }), id: "spawn_a" },
        { ...spawnCall({ prompt: "Second job", agent_type: "explore" }), id: "spawn_b" }
      ],
      subAgentHandler: {
        handleSpawnSubAgent: async () => {
          calls += 1;
          if (calls === 1) throw new Error("context file unreadable");
          return report("[sub-agent Kern completed] id: subagent-2, type: explore\n\nDone.");
        }
      }
    });

    await processSubAgentSpawnTurn(options);

    expect(toolMessages).toHaveLength(2);
    expect(toolMessages[0]).toContain("context file unreadable");
    expect(toolMessages[1]).toContain("Done.");
  });

  it("reports each agent as it ends, not the batch at once", async () => {
    let endSecond = (): void => {};
    const second = new Promise<void>((resolve) => (endSecond = resolve));
    const { options, toolMessages } = baseOptions({
      spawnCalls: [
        { ...spawnCall({ prompt: "Slow job", agent_type: "explore" }), id: "spawn_slow" },
        { ...spawnCall({ prompt: "Quick job", agent_type: "explore" }), id: "spawn_quick" }
      ],
      subAgentHandler: {
        handleSpawnSubAgent: async (call: { id: string }) => {
          if (call.id === "spawn_slow") await second;
          return report("[sub-agent Kern completed] id: subagent-2, type: explore\n\nDone.");
        }
      }
    });
    const ended: string[] = [];
    options.eventEmitter.emit = (event: { type: string; toolCallId: string }) => {
      if (event.type === "tool_result") ended.push(event.toolCallId);
    };

    const turn = processSubAgentSpawnTurn(options);
    await vi.waitFor(() => expect(ended).toEqual(["spawn_quick"]));
    expect(toolMessages).toHaveLength(0);
    endSecond();
    await turn;
    expect(ended).toEqual(["spawn_quick", "spawn_slow"]);
    expect(toolMessages).toHaveLength(2);
  });

  it("still spawns when the parent summary cannot be built", async () => {
    const { options, toolMessages } = baseOptions({
      spawnCalls: [spawnCall({ prompt: "Look around", agent_type: "explore" })],
      getHistory: () => Array.from({ length: 30 }, () => ({ role: "user", content: "x" })),
      history: {
        addMessage: (message: { role: string; content?: string }) => {
          if (message.role === "tool") toolMessages.push(message.content ?? "");
        },
        getSummary: async () => {
          throw new Error("summary model offline");
        }
      },
      subAgentHandler: {
        handleSpawnSubAgent: async () =>
          report("[sub-agent Kern completed] id: subagent-3, type: explore\n\nLooked.")
      }
    });

    await processSubAgentSpawnTurn(options);

    expect(toolMessages[0]).toContain("Looked.");
  });
});

describe("writer overlap across spawns of one batch", () => {
  it("flags a path only when several spawns wrote it, each path once per spawn", () => {
    const overlaps = findSharedWrites([
      // Read-only agents write nothing: never an overlap, whatever they were briefed on.
      new Set(),
      new Set(),
      new Set(["src/a.ts", "src/c.ts"]),
      new Set(["src/a.ts"]),
      new Set(["src/b.ts"])
    ]);
    expect([...overlaps.entries()]).toEqual([
      [2, [{ path: "src/a.ts", withSpawns: [4] }]],
      [3, [{ path: "src/a.ts", withSpawns: [3] }]]
    ]);
  });

  it("notes a shared write on both results and nothing for a file only one spawn wrote", async () => {
    const workspaceRoot = await makeTempDir("mokun-spawn-shared-");
    await mkdir(path.join(workspaceRoot, "src"), { recursive: true });
    for (const name of ["a.ts", "b.ts"]) await writeFile(path.join(workspaceRoot, "src", name), "");
    const calls = ["x", "y", "z"].map((id) => ({ ...spawnCall({ prompt: `Edit ${id}` }), id }));
    const wrote: Record<string, string[]> = { x: ["src/a.ts"], y: ["src/a.ts"], z: ["src/b.ts"] };
    const messages: Array<{ tool_call_id?: string; content?: string }> = [];
    await processSubAgentSpawnTurn({
      orchestratorId: "parent",
      workspaceRoot,
      role: "main",
      abortSignal: new AbortController().signal,
      spawnCalls: calls,
      eventEmitter: { emit: () => undefined } as never,
      history: {
        addMessage: (m: never) => void messages.push(m),
        getSummary: async () => ""
      } as never,
      subAgentHandler: {
        handleSpawnSubAgent: async (call: ProviderToolCall) => report("done", wrote[call.id])
      } as never,
      subAgentResultCompactor: new SubAgentResultCompactor(),
      filesCreatedBySubAgents: new Set<string>(),
      filesModifiedThisSession: new Map<string, string>(),
      getHistory: () => []
    });
    expect(messages[0]!.content).toContain("wrote the same files: `src/a.ts` (also spawn 2)");
    expect(messages[1]!.content).toContain("wrote the same files: `src/a.ts` (also spawn 1)");
    expect(messages[2]!.content).not.toContain("wrote the same files");
  });
});
