import { describe, expect, it } from "vitest";
import {
  parseTodosFromRaw,
  restoreSessionMessages,
  restoreTodosFromSession
} from "./session-restore.js";
import type { SessionData } from "./theme.js";
import type { StoreMessage } from "./agent-store.js";

describe("session-restore", () => {
  it("restoreSessionMessages filters roles and assigns ids", () => {
    const messages = restoreSessionMessages(
      [
        { role: "user", text: "hi", createdAt: 1 },
        { role: "assistant", text: "hello", createdAt: 2 },
        { role: "internal", text: "skip", createdAt: 3 } as SessionData["messages"][number]
      ],
      "restored"
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]?.id).toBe("restored-1");
    expect(messages[1]?.role).toBe("assistant");
  });

  it("keeps stored ids, so a rail's answer step still names its narration row", () => {
    const stored: SessionData["messages"] = [
      { id: "msg_100_1", role: "user", text: "build the page", createdAt: 100, order: 1 },
      {
        id: "msg_101_2",
        role: "assistant",
        text: "Checking the guide first.",
        createdAt: 101,
        order: 2
      },
      { id: "msg_102_3", role: "tool", text: "guide", createdAt: 102, order: 3 },
      {
        id: "msg_103_4",
        role: "assistant",
        text: "Built.",
        createdAt: 103,
        order: 4,
        turnPresentation: {
          turnId: "t",
          startedAt: 100,
          steps: [
            {
              id: "s1",
              kind: "answer",
              phase: "completed",
              title: "Answer",
              summary: "Checking the guide first.",
              icon: "tool",
              messageId: "msg_101_2"
            }
          ]
        }
      },
      { role: "user", text: "legacy row without an id", createdAt: 104, order: 5 }
    ];
    const restored = restoreSessionMessages(stored, "restored-s");
    const narration = restored.find((row) => row.text === "Checking the guide first.");
    const owner = restored.find((row) => row.turnPresentation);
    expect(owner?.turnPresentation?.steps[0]?.messageId).toBe(narration?.id);
    expect(restored.at(-1)?.id).toBe("restored-s-5");
    expect(new Set(restored.map((row) => row.id)).size).toBe(restored.length);
  });

  it("does not revive a plan-approval mark: the approval mode is not persisted", () => {
    const [restored] = restoreSessionMessages(
      [{ role: "assistant", text: "Plan.", createdAt: 1, planApproval: true }],
      "restored"
    );
    expect(restored).not.toHaveProperty("planApproval");
  });

  it("drops the legacy seeded welcome message on restore but keeps real system notices", () => {
    const messages = restoreSessionMessages(
      [
        {
          role: "system",
          text: "Welcome to Mokun. What's the smallest useful thing you could ship today?",
          createdAt: 1
        },
        { role: "user", text: "hi", createdAt: 2 },
        { role: "system", text: "Error: provider unavailable", createdAt: 3 },
        {
          role: "system",
          text: "⚠ Previous session was interrupted (process crashed or was force-quit).",
          createdAt: 4
        }
      ],
      "restored"
    );
    expect(messages.map((message) => message.text)).toEqual([
      "hi",
      "Error: provider unavailable",
      "⚠ Previous session was interrupted (process crashed or was force-quit)."
    ]);
  });

  it("parseTodosFromRaw accepts markdown strings", () => {
    const todos = parseTodosFromRaw("- [ ] First\n- [x] Done");
    expect(todos).toHaveLength(2);
    expect(todos[0]?.status).toBe("pending");
    expect(todos[1]?.status).toBe("completed");
  });

  it("restoreTodosFromSession prefers saved session todos", () => {
    const session = {
      messages: [],
      todos: [{ id: "t1", content: "Ship feature", status: "in_progress" }]
    } as unknown as SessionData;
    const todos = restoreTodosFromSession(session, []);
    expect(todos).toEqual([{ id: "t1", content: "Ship feature", status: "in_progress" }]);
  });

  it("restoreTodosFromSession falls back to update_todo_list tool calls", () => {
    const restored: StoreMessage[] = [
      {
        id: "m1",
        order: 1,
        role: "assistant",
        text: "",
        createdAt: 1,
        toolCalls: [
          {
            id: "tc1",
            type: "function",
            function: {
              name: "update_todo_list",
              arguments: JSON.stringify({
                todos: [{ content: "From tool", status: "pending" }]
              })
            }
          }
        ]
      }
    ];
    const session = { messages: [] } as unknown as SessionData;
    const todos = restoreTodosFromSession(session, restored);
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ content: "From tool", status: "pending" });
    expect(todos[0]?.id).toMatch(/^todo-[a-f0-9]+-0$/);
  });

  it("restoreTodosFromSession reads update_todo_list arguments the model double-encoded", () => {
    const doubled = JSON.stringify(
      JSON.stringify({ todos: [{ content: "Encoded twice", status: "pending" }] })
    );
    const restored: StoreMessage[] = [
      {
        id: "m1",
        order: 1,
        role: "assistant",
        text: "",
        createdAt: 1,
        toolCalls: [
          {
            id: "tc1",
            type: "function",
            function: { name: "update_todo_list", arguments: doubled }
          }
        ]
      }
    ];
    const todos = restoreTodosFromSession({ messages: [] } as unknown as SessionData, restored);
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ content: "Encoded twice", status: "pending" });
  });

  it("restoreTodosFromSession replays history in order and honours a saved empty list", () => {
    const call = (id: string, args: unknown): StoreMessage => ({
      id,
      order: 1,
      role: "assistant",
      text: "",
      createdAt: 1,
      toolCalls: [
        {
          id,
          type: "function",
          function: { name: "update_todo_list", arguments: JSON.stringify(args) }
        }
      ]
    });
    const restored = [
      call("a", {
        todos: [
          { id: "t1", content: "One", status: "pending" },
          { id: "t2", content: "Two", status: "pending" }
        ]
      }),
      call("b", { merge: true, todos: [{ id: "t1", content: "One", status: "completed" }] })
    ];
    const todos = restoreTodosFromSession({ messages: [] } as unknown as SessionData, restored);
    expect(todos.map((t) => [t.id, t.status])).toEqual([
      ["t1", "completed"],
      ["t2", "pending"]
    ]);
    expect(
      restoreTodosFromSession({ messages: [], todos: [] } as unknown as SessionData, restored)
    ).toEqual([]);
  });

  it("parseTodosFromRaw preserves ids and optional kind/cancelled", () => {
    const todos = parseTodosFromRaw([
      {
        id: "t1",
        content: "Ship",
        status: "cancelled",
        kind: "work"
      },
      {
        id: "t2",
        content: "Verify project",
        status: "pending",
        kind: "verify_project"
      }
    ]);
    expect(todos).toEqual([
      { id: "t1", content: "Ship", status: "cancelled", kind: "work" },
      {
        id: "t2",
        content: "Verify project",
        status: "pending",
        kind: "verify_project"
      }
    ]);
  });

  it("restore migration matrix: legacy markdown session todos", () => {
    const session = {
      messages: [],
      todos: "- [-] Old markdown step\n- [ ] Next"
    } as unknown as SessionData;
    const todos = restoreTodosFromSession(session, []);
    expect(todos).toHaveLength(2);
    expect(todos[0]).toMatchObject({ content: "Old markdown step", status: "in_progress" });
    expect(todos[1]).toMatchObject({ content: "Next", status: "pending" });
  });

  it("restore migration matrix: markdown-era tool args without kind", () => {
    const restored: StoreMessage[] = [
      {
        id: "m1",
        order: 1,
        role: "assistant",
        text: "",
        createdAt: 1,
        toolCalls: [
          {
            id: "tc1",
            type: "function",
            function: {
              name: "update_todo_list",
              arguments: JSON.stringify({
                todos: "- [x] Done via markdown\n- [~] Dropped"
              })
            }
          }
        ]
      }
    ];
    const todos = restoreTodosFromSession({ messages: [] } as unknown as SessionData, restored);
    expect(todos).toHaveLength(2);
    expect(todos[0]).toMatchObject({ content: "Done via markdown", status: "completed" });
    expect(todos[1]).toMatchObject({ content: "Dropped", status: "cancelled" });
    expect(todos.every((t) => t.kind === undefined)).toBe(true);
  });

  it("restore migration matrix: unknown status becomes pending", () => {
    const todos = parseTodosFromRaw([{ id: "x", content: "Weird", status: "blocked" }]);
    expect(todos).toEqual([{ id: "x", content: "Weird", status: "pending" }]);
  });
});

describe("session-restore sub-agent runs", () => {
  it("settles a run left open on disk as interrupted", () => {
    const run = {
      agentId: "Glyph",
      name: "Glyph",
      agentType: "explore",
      title: "Map",
      brief: "Map it",
      status: "running",
      startedAt: 10,
      activity: "Reading a.ts",
      steps: [
        {
          id: "c1",
          toolName: "workspace_read",
          title: "Read a.ts",
          icon: "read",
          phase: "running",
          startedAt: 20
        }
      ]
    };
    const [restored] = restoreSessionMessages(
      [
        {
          role: "system",
          text: "▶ Sub-agent started: Glyph — Map",
          createdAt: 10,
          subAgentRun: run
        }
      ],
      "r"
    );
    expect(restored?.subAgentRun).toMatchObject({ status: "interrupted", endedAt: 20 });
    expect(restored?.subAgentRun?.icon).toMatch(/^[a-z]+$/);
    expect(restored?.subAgentRun?.activity).toBeUndefined();
    expect(restored?.subAgentRun?.steps[0]?.phase).toBe("failed");
  });

  it("backfills the display digest of a completed checkpoint stored without one", () => {
    const [row] = restoreSessionMessages(
      [
        {
          role: "system",
          text: "Context compacted",
          createdAt: 1,
          noticeKind: "context_compacted",
          compaction: {
            status: "completed",
            trigger: "auto",
            summary: "## Goal\n- Ship it\n\n## Blocked\n- (none)",
            replacedMessages: 12
          }
        } as SessionData["messages"][number]
      ],
      "restored"
    );
    expect(row?.compaction?.digest).toEqual([{ heading: "Goal", items: ["Ship it"] }]);
    expect(row?.text).toBe("Context compacted · 12 messages");
    expect(row?.noticeArgs).toEqual({ status: "completed", replacedMessages: 12 });
  });
});
