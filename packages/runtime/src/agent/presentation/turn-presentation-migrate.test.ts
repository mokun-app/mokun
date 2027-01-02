import { describe, expect, it } from "vitest";
import type { StoreMessage } from "../../contracts/store-message.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { migrateTurnPresentations } from "./turn-presentation-migrate.js";

function msg(partial: Partial<StoreMessage> & Pick<StoreMessage, "role" | "text">): StoreMessage {
  return {
    id: partial.id ?? `id_${Math.random().toString(36).slice(2, 8)}`,
    order: partial.order ?? 1,
    createdAt: partial.createdAt ?? 1_700_000_000_000,
    ...partial
  };
}

describe("migrateTurnPresentations", () => {
  it("says whether anything changed, and is stable on its own output", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "count", order: 1 }),
      msg({ id: "t1", role: "tool", text: "12", toolName: "read_file", order: 2 }),
      msg({ id: "a1", role: "assistant", text: "Twelve.", order: 3 })
    ];
    const first = migrateTurnPresentations(messages);
    const second = migrateTurnPresentations(first.messages);
    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);
    expect(second.messages).toEqual(first.messages);
  });

  it("returns a stored tool presentation that already has its detail unchanged", () => {
    const tool = msg({
      id: "t1",
      role: "tool",
      text: "file body",
      toolName: "read_file",
      toolCallId: "c1",
      order: 3,
      presentation: {
        ...buildToolPresentation({
          toolName: "read_file",
          phase: "completed",
          isError: false,
          startedAt: 1,
          rawOutput: "file body"
        }),
        detail: { output: { preview: "file body", truncated: false } }
      }
    });
    const messages = [
      msg({ id: "u1", role: "user", text: "open notes", order: 1 }),
      msg({
        id: "a1",
        role: "assistant",
        text: "",
        order: 2,
        toolCalls: [
          { id: "c1", type: "function", function: { name: "read_file", arguments: "{not json" } }
        ]
      }),
      tool
    ];
    const result = migrateTurnPresentations(messages);
    expect(result.upgradedTools).toBe(0);
    expect(result.messages[2]).toBe(tool);
  });

  it("is a no-op when assistants already have turnPresentation", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "hi", order: 1 }),
      msg({
        id: "a1",
        role: "assistant",
        text: "done",
        order: 2,
        turnPresentation: {
          turnId: "t1",
          startedAt: 1,
          steps: [
            {
              id: "s1",
              kind: "thinking",
              phase: "completed",
              title: "Thought",
              summary: "x",
              icon: "tool"
            }
          ]
        }
      })
    ];
    const result = migrateTurnPresentations(messages);
    expect(result.upgradedAssistants).toBe(0);
    expect(result.messages[1]!.turnPresentation?.turnId).toBe("t1");
  });

  it("backfills turnPresentation from tool presentation + assistant reasoning", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "read auth", order: 1 }),
      msg({
        id: "a0",
        role: "assistant",
        text: "",
        order: 2,
        reasoning: "I will read the auth module first."
      }),
      msg({
        id: "t1",
        role: "tool",
        text: "file contents",
        order: 3,
        toolName: "workspace_read",
        toolCallId: "call_1",
        presentation: {
          kind: "tool",
          phase: "completed",
          title: "Read",
          summary: "src/auth.ts",
          subtitle: "src/auth.ts",
          icon: "read",
          targetPath: "src/auth.ts"
        }
      }),
      msg({ id: "a1", role: "assistant", text: "Auth looks fine.", order: 4 })
    ];

    const result = migrateTurnPresentations(messages);
    expect(result.upgradedAssistants).toBe(1);
    const tp = result.messages[3]!.turnPresentation;
    expect(tp).toBeDefined();
    expect(tp!.steps.map((s) => s.kind)).toEqual(["thinking", "tool"]);
    expect(tp!.steps[1]!.title).toBe("Read");
    expect(tp!.collapseSummary).toBeTruthy();
  });

  it("closes historical running tool projections when restoring a terminal session", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "analyze", order: 1 }),
      msg({
        id: "t1",
        role: "tool",
        text: "…",
        order: 2,
        toolName: "run_analysis",
        toolCallId: "call_1",
        presentation: {
          kind: "tool",
          phase: "running",
          title: "Analyzing",
          summary: "Analyzing attachment",
          icon: "tool"
        }
      }),
      msg({
        id: "a1",
        role: "assistant",
        text: "Stopped.",
        order: 3,
        turnPresentation: {
          turnId: "terminal_turn",
          startedAt: 1,
          steps: [
            {
              id: "tool_step",
              kind: "tool",
              phase: "pending",
              title: "Analyzing",
              summary: "Analyzing attachment",
              icon: "tool",
              toolName: "run_analysis",
              toolCallId: "call_1"
            }
          ]
        }
      })
    ];

    const result = migrateTurnPresentations(messages);
    expect(result.upgradedTools).toBe(1);
    expect(result.upgradedAssistants).toBe(1);
    expect(result.messages[1]!.presentation?.phase).toBe("cancelled");
    expect(result.messages[2]!.turnPresentation?.steps[0]?.phase).toBe("cancelled");
    expect(result.messages[2]!.turnPresentation?.collapseSummary).toContain("cancelled");
  });

  it("synthesizes missing tool presentation then attaches turnPresentation", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "search", order: 1 }),
      msg({
        id: "t1",
        role: "tool",
        text: "matches",
        order: 2,
        toolName: "workspace_search",
        toolCallId: "call_2"
      }),
      msg({ id: "a1", role: "assistant", text: "Found it.", order: 3 })
    ];

    const result = migrateTurnPresentations(messages);
    expect(result.upgradedTools).toBe(1);
    expect(result.upgradedAssistants).toBe(1);
    expect(result.messages[1]!.presentation?.kind).toBe("tool");
    expect(result.messages[2]!.turnPresentation?.steps).toHaveLength(1);
    expect(result.messages[2]!.turnPresentation?.steps[0]!.kind).toBe("tool");
  });

  it("recovers a shell command from its persisted assistant tool call", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "run tests", order: 1 }),
      msg({
        id: "a0",
        role: "assistant",
        text: "",
        order: 2,
        toolCalls: [
          {
            id: "call_shell",
            type: "function",
            function: { name: "shell_exec", arguments: JSON.stringify({ command: "npm test" }) }
          }
        ]
      }),
      msg({
        id: "t1",
        role: "tool",
        text: "Tests passed",
        order: 3,
        toolName: "shell_exec",
        toolCallId: "call_shell"
      }),
      msg({ id: "a1", role: "assistant", text: "Done.", order: 4 })
    ];

    const result = migrateTurnPresentations(messages);
    expect(result.messages[2]!.presentation?.command).toBe("npm test");
    expect(result.messages[3]!.turnPresentation?.steps[0]?.command).toBe("npm test");
  });

  it("includes mid-loop answer steps when tools follow narration", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "fix", order: 1 }),
      msg({ id: "a0", role: "assistant", text: "Checking the failing test.", order: 2 }),
      msg({
        id: "t1",
        role: "tool",
        text: "ok",
        order: 3,
        toolName: "shell_exec",
        presentation: {
          kind: "tool",
          phase: "completed",
          title: "Ran",
          summary: "Ran",
          icon: "terminal"
        }
      }),
      msg({ id: "a1", role: "assistant", text: "Fixed.", order: 4 })
    ];

    const result = migrateTurnPresentations(messages);
    const kinds = result.messages[3]!.turnPresentation!.steps.map((s) => s.kind);
    expect(kinds).toEqual(["answer", "tool"]);
  });

  it("reconstructs long narration in full, not from the capped message label", () => {
    const prose = `${"Checking the failing test. ".repeat(200)}Found it.`;
    const messages = [
      msg({ id: "u1", role: "user", text: "fix", order: 1 }),
      msg({
        id: "a0",
        role: "assistant",
        text: prose,
        order: 2,
        presentation: {
          kind: "answer",
          phase: "completed",
          title: "Answer",
          summary: `${prose.slice(0, 3_997)}…`,
          icon: "tool"
        }
      }),
      msg({
        id: "t1",
        role: "tool",
        text: "ok",
        order: 3,
        toolName: "shell_exec",
        presentation: {
          kind: "tool",
          phase: "completed",
          title: "Ran",
          summary: "Ran",
          icon: "terminal"
        }
      }),
      msg({ id: "a1", role: "assistant", text: "Fixed.", order: 4 })
    ];

    const steps = migrateTurnPresentations(messages).messages[3]!.turnPresentation!.steps;
    expect(steps[0]?.kind).toBe("answer");
    expect(steps[0]?.summary).toBe(prose);
  });

  it("names the message each reconstructed answer step paints", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "fix", order: 1 }),
      msg({ id: "a0", role: "assistant", text: "Checking the build.", order: 2 }),
      msg({
        id: "t1",
        role: "tool",
        text: "ok",
        order: 3,
        toolName: "shell_exec",
        presentation: {
          kind: "tool",
          phase: "completed",
          title: "Ran",
          summary: "Ran",
          icon: "terminal"
        }
      }),
      msg({ id: "a1", role: "assistant", text: "Fixed.", order: 4 })
    ];
    const steps = migrateTurnPresentations(messages).messages[3]!.turnPresentation!.steps;
    expect(steps.find((step) => step.kind === "answer")?.messageId).toBe("a0");
  });

  it("stamps a stored rail's answer steps, also a 4000-char truncated narration", () => {
    const prose = `${"Checking the failing test. ".repeat(200)}Found it.`;
    const answer = (id: string, summary: string) => ({
      id,
      kind: "answer" as const,
      phase: "completed" as const,
      title: "Answer",
      summary,
      icon: "tool" as const
    });
    const messages = [
      msg({ id: "u1", role: "user", text: "fix", order: 1 }),
      msg({ id: "a0", role: "assistant", text: prose, order: 2 }),
      msg({ id: "a1", role: "assistant", text: "Reading the log.", order: 3 }),
      msg({
        id: "a2",
        role: "assistant",
        text: "Fixed.",
        order: 4,
        turnPresentation: {
          turnId: "t",
          startedAt: 1,
          steps: [
            answer("s1", `${prose.slice(0, 3_997)}…`),
            answer("s2", "Reading the log."),
            answer("s3", "Said nowhere")
          ]
        }
      })
    ];
    const result = migrateTurnPresentations(messages);
    const steps = result.messages[3]!.turnPresentation!.steps;
    expect(steps.map((step) => step.messageId)).toEqual(["a0", "a1", undefined]);
    expect(migrateTurnPresentations(result.messages).messages[3]).toBe(result.messages[3]);
  });

  it("re-owns an answer step whose message id no row of the turn carries", () => {
    const messages = [
      msg({ id: "restored-s-1", role: "user", text: "build it", order: 1 }),
      msg({ id: "restored-s-2", role: "assistant", text: "Checking the guide first.", order: 2 }),
      msg({
        id: "restored-s-3",
        role: "assistant",
        text: "Done.",
        order: 3,
        turnPresentation: {
          turnId: "t",
          startedAt: 1,
          steps: [
            {
              id: "s1",
              kind: "answer",
              phase: "completed",
              title: "Answer",
              summary: "Checking the guide first.",
              icon: "tool",
              messageId: "msg_1_2"
            }
          ]
        }
      })
    ];
    const result = migrateTurnPresentations(messages);
    expect(result.messages[2]!.turnPresentation!.steps[0]?.messageId).toBe("restored-s-2");
    // Counted, so a load that otherwise keeps the stored record takes the repaired one.
    expect(result.upgradedAssistants).toBe(1);
  });

  it("owns an answer step of an already linked answer by its authored text", () => {
    const messages = [
      msg({ id: "u", role: "user", text: "build it", order: 1 }),
      msg({
        id: "a0",
        role: "assistant",
        text: "Checking [1](<https://kites.example/guide>) first.",
        modelText: "Checking [1] first.",
        order: 2
      }),
      msg({
        id: "a1",
        role: "assistant",
        text: "Done.",
        order: 3,
        turnPresentation: {
          turnId: "t",
          startedAt: 1,
          steps: [
            {
              id: "s1",
              kind: "answer",
              phase: "completed",
              title: "Answer",
              summary: "Checking [1] first.",
              icon: "tool"
            }
          ]
        }
      })
    ];
    const result = migrateTurnPresentations(messages);
    expect(result.messages[2]!.turnPresentation!.steps[0]?.messageId).toBe("a0");
  });

  it("flags the write steps of a stored rail that predates countsInDiff, once", () => {
    const step = (id: string, icon: "write" | "read", toolName: string) => ({
      id,
      kind: "tool" as const,
      phase: "completed" as const,
      title: "t",
      summary: "",
      icon,
      toolName,
      additions: 4
    });
    const messages = [
      msg({ id: "u1", role: "user", text: "edit", order: 1 }),
      msg({
        id: "a1",
        role: "assistant",
        text: "Done.",
        order: 2,
        turnPresentation: {
          turnId: "t",
          startedAt: 1,
          steps: [step("s1", "write", "workspace_replace"), step("s2", "read", "workspace_read")]
        }
      })
    ];
    const result = migrateTurnPresentations(messages);
    const steps = result.messages[1]!.turnPresentation!.steps;
    expect(steps.map((s) => s.countsInDiff)).toEqual([true, undefined]);
    expect(migrateTurnPresentations(result.messages).messages[1]).toBe(result.messages[1]);
  });

  it("backfills the turn's tool sources onto an old answer, keeping the numbering", () => {
    const web = { url: "https://example.test/a", title: "A" };
    const file = { url: "file:///tmp/notes.txt", title: "Notes" };
    const messages = [
      msg({ id: "u1", role: "user", text: "look it up", order: 1 }),
      msg({
        id: "a0",
        role: "assistant",
        text: "Searching.",
        order: 2,
        toolCalls: [
          { id: "c1", type: "function", function: { name: "web_search", arguments: "{}" } }
        ]
      }),
      msg({
        id: "t1",
        role: "tool",
        text: "r",
        order: 3,
        toolName: "web_search",
        citations: [web]
      }),
      msg({
        id: "a1",
        role: "assistant",
        text: "A [1] and notes [2].",
        order: 4,
        citations: [file]
      })
    ];
    const result = migrateTurnPresentations(messages).messages;
    expect(result[3]!.citations?.map((c) => c.url)).toEqual([web.url, file.url]);
    // A second load leaves the answer as it is.
    expect(migrateTurnPresentations(result).messages[3]).toBe(result[3]);
    // Narration with calls takes none; it hands its sources to the answer.
    expect(result[1]!.citations).toBeUndefined();
  });

  it("does not upgrade empty turns with only a plain assistant reply", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "hi", order: 1 }),
      msg({ id: "a1", role: "assistant", text: "hello", order: 2 })
    ];
    const result = migrateTurnPresentations(messages);
    expect(result.upgradedAssistants).toBe(0);
    expect(result.messages[1]!.turnPresentation).toBeUndefined();
  });

  it("keeps the identity of every message it does not upgrade", () => {
    const user = msg({ id: "u1", role: "user", text: "list the files", order: 1 });
    const tool = msg({
      id: "t1",
      role: "tool",
      text: "a.ts\nb.ts",
      order: 2,
      toolName: "list_dir"
    });
    const answer = msg({ id: "a1", role: "assistant", text: "Two files.", order: 3 });

    const result = migrateTurnPresentations([user, tool, answer]);

    expect(result.upgradedTools).toBe(1);
    expect(result.messages[0]).toBe(user);
    expect(result.messages[1]).not.toBe(tool);
    expect(result.messages[1]!.presentation).toBeDefined();
    expect(tool.presentation).toBeUndefined();
  });

  it("links old sub-agent tool rows and their rail steps to the runs they started or addressed", () => {
    const toolPresentation = (title: string) => ({
      kind: "tool" as const,
      phase: "completed" as const,
      title,
      summary: title,
      icon: "tool" as const
    });
    const run = {
      agentId: "agent-3",
      name: "Glyph",
      agentType: "explore" as const,
      title: "Map",
      brief: "Map the garden planner modules",
      status: "completed" as const,
      startedAt: 1,
      steps: []
    };
    const sibling = {
      ...run,
      agentId: "agent-4",
      name: "Quill",
      title: "Scan",
      brief: "Scan the watering schedule tests"
    };
    const messages = [
      msg({ id: "u1", role: "user", text: "go", order: 1 }),
      msg({
        id: "a0",
        role: "assistant",
        text: "",
        order: 2,
        toolCalls: [
          {
            id: "c-spawn",
            type: "function",
            function: {
              name: "spawn_subagent",
              arguments: '{"prompt":"Map the garden planner modules","agent_type":"explore"}'
            }
          },
          {
            id: "c-wait",
            type: "function",
            function: { name: "subagent_task", arguments: '{"action":"wait","agent_id":"Glyph"}' }
          }
        ]
      }),
      msg({ id: "r1", role: "system", text: "started", order: 3, subAgentRun: run }),
      msg({ id: "r0", role: "system", text: "started", order: 3, subAgentRun: sibling }),
      msg({
        id: "t1",
        role: "tool",
        text: "ok",
        order: 4,
        toolName: "spawn_subagent",
        toolCallId: "c-spawn",
        presentation: toolPresentation("Sub-agent Map")
      }),
      msg({
        id: "t2",
        role: "tool",
        text: "ok",
        order: 5,
        toolName: "subagent_task",
        toolCallId: "c-wait",
        presentation: toolPresentation("Sub-agent Glyph")
      }),
      msg({
        id: "a1",
        role: "assistant",
        text: "done",
        order: 6,
        turnPresentation: {
          turnId: "t",
          startedAt: 1,
          steps: [
            {
              id: "s1",
              kind: "tool",
              phase: "completed",
              title: "Sub-agent Map",
              summary: "x",
              icon: "tool",
              toolCallId: "c-spawn"
            }
          ]
        }
      })
    ];
    const out = migrateTurnPresentations(messages).messages;
    const byId = (id: string) => out.find((m) => m.id === id)!;
    expect(byId("t1").presentation?.subAgentId).toBe("agent-3");
    expect(byId("t2").presentation?.subAgentId).toBe("agent-3");
    expect(byId("r1").subAgentRun?.spawnToolCallId).toBe("c-spawn");
    expect(byId("r0").subAgentRun?.spawnToolCallId).toBeUndefined();
    expect(byId("a1").turnPresentation?.steps[0]?.subAgentId).toBe("agent-3");
  });

  it("backfills groups on a stored turn that predates them, once", () => {
    const stored = {
      turnId: "t1",
      startedAt: 1,
      steps: [
        {
          id: "s1",
          kind: "tool" as const,
          phase: "completed" as const,
          title: "Read a.ts",
          summary: "",
          icon: "read" as const,
          toolName: "workspace_read"
        },
        {
          id: "s2",
          kind: "tool" as const,
          phase: "completed" as const,
          title: "Read b.ts",
          summary: "",
          icon: "read" as const,
          toolName: "workspace_read"
        }
      ]
    };
    const messages = [
      msg({ id: "u1", role: "user", text: "look", order: 1 }),
      msg({ id: "a1", role: "assistant", text: "seen", order: 2, turnPresentation: stored })
    ];
    const result = migrateTurnPresentations(messages);
    expect(result.upgradedAssistants).toBe(0);
    const groups = result.messages[1]!.turnPresentation!.groups!;
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      id: "group_s1",
      stepIds: ["s1", "s2"],
      collapses: true
    });
    expect(groups[0]!.chips.map((chip) => chip.text)).toEqual(["Explored 2 files"]);
    const again = migrateTurnPresentations(result.messages);
    expect(again.upgradedAssistants).toBe(0);
    expect(again.messages[1]).toBe(result.messages[1]);
  });

  it("builds groups for a turn reconstructed from messages", () => {
    const messages = [
      msg({ id: "u1", role: "user", text: "find it", order: 1 }),
      msg({
        id: "a1",
        role: "assistant",
        text: "found",
        order: 2,
        toolCalls: [
          { id: "c1", type: "function", function: { name: "web_search", arguments: "{}" } }
        ]
      }),
      msg({
        id: "t1",
        role: "tool",
        text: "ok",
        toolName: "web_search",
        toolCallId: "c1",
        order: 3
      })
    ];
    const turn = migrateTurnPresentations(messages).messages[1]!.turnPresentation!;
    expect(turn.groups).toHaveLength(1);
    expect(turn.groups![0]!.stepIds).toEqual(
      turn.steps.filter((step) => step.kind !== "answer").map((step) => step.id)
    );
  });
});
