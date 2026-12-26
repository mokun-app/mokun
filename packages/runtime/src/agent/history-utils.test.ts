import { describe, expect, it } from "vitest";

import type { AgentState } from "../contracts/agent-state.js";
import type { ProviderMessage } from "../provider/openai-compatible-gateway.js";
import {
  resolveHistoryAfterConversationTruncate,
  storedAttachmentToolPath,
  toProviderHistoryMessages,
  truncateProviderHistoryToUserTurns
} from "./history-utils.js";

describe("cold-start document attachment stubs", () => {
  it("appends a path-preserving DOC_CONTEXT stub for stored document attachments", () => {
    const state = {
      messages: [
        {
          id: "user-1",
          order: 1,
          role: "user",
          text: "kritische Analyse bitte",
          createdAt: 1,
          documentAttachments: [
            {
              id: "doc-1",
              filename: "strategy.docx",
              originalPath:
                "/Users/me/Chat Projects/Projects/brandkit/chats/sess-1/uploads/strategy.docx",
              kind: "word"
            }
          ]
        }
      ]
    } as unknown as AgentState;

    const history = toProviderHistoryMessages(state, 10);
    const userMessage = history.find((m) => m.role === "user");
    const content = String(userMessage?.content ?? "");

    expect(content).toContain("kritische Analyse bitte");
    expect(content).toContain("[DOC_CONTEXT]");
    expect(content).toContain('filename="strategy.docx"');
    // Absolute store path → path relative to the chat session root (its workspace).
    expect(content).toContain('path="uploads/strategy.docx"');
    expect(content).toContain('kind="word"');
    // Self-closing identity stubs only — no fabricated document body.
    expect(content).toContain("<document ");
    expect(content).toContain("/>");
    expect(content).not.toContain("</document>");
  });

  it("keeps a legacy project-level upload path absolute (outside the chat session root)", () => {
    expect(
      storedAttachmentToolPath(
        "/Users/me/Chat Projects/Projects/brandkit/uploads/brandkit-chat/strategy.docx"
      )
    ).toBe("/Users/me/Chat Projects/Projects/brandkit/uploads/brandkit-chat/strategy.docx");
    expect(storedAttachmentToolPath("/p/chats/sess-1/uploads/a.pdf")).toBe("uploads/a.pdf");
  });

  it("omits path= when the original path has no uploads layout marker", () => {
    const state = {
      messages: [
        {
          id: "user-1",
          order: 1,
          role: "user",
          text: "analyse",
          createdAt: 1,
          documentAttachments: [
            { id: "doc-1", filename: "external.pdf", originalPath: "/tmp/external.pdf" }
          ]
        }
      ]
    } as unknown as AgentState;

    const history = toProviderHistoryMessages(state, 10);
    const content = String(history[0]?.content ?? "");
    expect(content).toContain('filename="external.pdf"');
    expect(content).not.toContain('path="');
  });

  it("does not append a stub for messages without document attachments", () => {
    const state = {
      messages: [{ id: "user-1", order: 1, role: "user", text: "plain message", createdAt: 1 }]
    } as unknown as AgentState;

    const history = toProviderHistoryMessages(state, 10);
    expect(String(history[0]?.content)).not.toContain("[DOC_CONTEXT]");
  });
});

describe("toProviderHistoryMessages", () => {
  it("does not replay assistant pre-tool prose as continuation context", () => {
    const state = {
      messages: [
        {
          id: "user-1",
          order: 1,
          role: "user",
          text: "What did we discuss in this project?",
          createdAt: 1
        },
        {
          id: "assistant-1",
          order: 2,
          role: "assistant",
          text: "Good question, I will check memory.",
          createdAt: 2,
          toolCalls: [
            {
              id: "call-1",
              type: "function",
              function: { name: "recall_memories", arguments: "{}" }
            }
          ]
        },
        {
          id: "tool-1",
          order: 3,
          role: "tool",
          text: '{"success":true}',
          createdAt: 3,
          toolCallId: "call-1"
        }
      ]
    } as unknown as AgentState;

    const history = toProviderHistoryMessages(state, 10);
    const assistant = history.find((message) => message.role === "assistant");

    expect(assistant).toMatchObject({
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "call-1",
          type: "function",
          function: { name: "recall_memories", arguments: "{}" }
        }
      ]
    });
  });

  it("prefers modelText over display summary for tool results", () => {
    const state = {
      messages: [
        { id: "user-1", order: 1, role: "user", text: "search", createdAt: 1 },
        {
          id: "assistant-1",
          order: 2,
          role: "assistant",
          text: "",
          createdAt: 2,
          toolCalls: [
            {
              id: "call-1",
              type: "function",
              function: { name: "workspace_search", arguments: "{}" }
            }
          ]
        },
        {
          id: "tool-1",
          order: 3,
          role: "tool",
          text: "**Search** 1 hit",
          modelText: "src/a.ts:1: match body",
          createdAt: 3,
          toolCallId: "call-1"
        }
      ]
    } as unknown as AgentState;

    const history = toProviderHistoryMessages(state, 10);
    const tool = history.find((message) => message.role === "tool");
    expect(tool).toMatchObject({
      role: "tool",
      content: "src/a.ts:1: match body",
      tool_call_id: "call-1"
    });
  });

  it("drops tool results whose matching assistant tool call is no longer in history", () => {
    const state = {
      messages: [
        {
          id: "user-1",
          order: 1,
          role: "user",
          text: "older turn",
          createdAt: 1
        },
        {
          id: "assistant-1",
          order: 2,
          role: "assistant",
          text: "",
          createdAt: 2,
          toolCalls: [
            {
              id: "old-call",
              type: "function",
              function: { name: "workspace_read", arguments: "{}" }
            }
          ]
        },
        {
          id: "user-2",
          order: 3,
          role: "user",
          text: "newer turn",
          createdAt: 3
        },
        {
          id: "tool-1",
          order: 4,
          role: "tool",
          text: '{"content":"late stale result"}',
          createdAt: 4,
          toolCallId: "old-call"
        },
        {
          id: "assistant-2",
          order: 5,
          role: "assistant",
          text: "Done.",
          createdAt: 5
        }
      ]
    } as unknown as AgentState;

    const history = toProviderHistoryMessages(state, 1);

    expect(history).toEqual([
      { role: "user", content: "newer turn" },
      { role: "assistant", content: "Done." }
    ]);
  });

  it("keeps valid assistant tool call/result pairs after turn trimming", () => {
    const state = {
      messages: [
        { id: "user-1", order: 1, role: "user", text: "older turn", createdAt: 1 },
        { id: "assistant-1", order: 2, role: "assistant", text: "old done", createdAt: 2 },
        { id: "user-2", order: 3, role: "user", text: "newer turn", createdAt: 3 },
        {
          id: "assistant-2",
          order: 4,
          role: "assistant",
          text: "I will inspect.",
          createdAt: 4,
          toolCalls: [
            {
              id: "new-call",
              type: "function",
              function: { name: "workspace_read", arguments: "{}" }
            }
          ]
        },
        {
          id: "tool-1",
          order: 5,
          role: "tool",
          text: '{"content":"ok"}',
          createdAt: 5,
          toolCallId: "new-call"
        }
      ]
    } as unknown as AgentState;

    expect(toProviderHistoryMessages(state, 1)).toEqual([
      { role: "user", content: "newer turn" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "new-call",
            type: "function",
            function: { name: "workspace_read", arguments: "{}" }
          }
        ]
      },
      { role: "tool", content: '{"content":"ok"}', tool_call_id: "new-call" }
    ]);
  });
});

describe("truncateProviderHistoryToUserTurns (H3)", () => {
  const fullToolResult = "x".repeat(5_000);

  const liveHistory: ProviderMessage[] = [
    { role: "user", content: "first" },
    {
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "call-1",
          type: "function",
          function: { name: "web_search", arguments: "{}" }
        }
      ]
    },
    { role: "tool", content: fullToolResult, tool_call_id: "call-1" },
    { role: "assistant", content: "done researching" },
    { role: "user", content: "second" },
    { role: "assistant", content: "follow-up answer" }
  ];

  it("keeps full-fidelity tool output when truncating before a later user turn", () => {
    const truncated = truncateProviderHistoryToUserTurns(liveHistory, 1);
    expect(truncated).toHaveLength(4);
    expect(truncated.at(-1)).toMatchObject({ role: "assistant", content: "done researching" });
    expect(truncated.find((m) => m.role === "tool")?.content).toBe(fullToolResult);
  });

  it("returns empty history when no user turns are retained", () => {
    expect(truncateProviderHistoryToUserTurns(liveHistory, 0)).toEqual([]);
  });
});

describe("resolveHistoryAfterConversationTruncate (H3)", () => {
  it("prefers live history over store display stubs", () => {
    const full = "full-tool-output-" + "y".repeat(1_000);
    const live: ProviderMessage[] = [
      { role: "user", content: "search the web" },
      {
        role: "assistant",
        content: "",
        tool_calls: [
          {
            id: "call-1",
            type: "function",
            function: { name: "web_search", arguments: "{}" }
          }
        ]
      },
      { role: "tool", content: full, tool_call_id: "call-1" },
      { role: "user", content: "regenerate me" }
    ];

    const retainedStoreMessages = [
      {
        id: "u1",
        order: 1,
        role: "user" as const,
        text: "search the web",
        createdAt: 1
      },
      {
        id: "a1",
        order: 2,
        role: "assistant" as const,
        text: "",
        createdAt: 2,
        toolCalls: [
          {
            id: "call-1",
            type: "function" as const,
            function: { name: "web_search", arguments: "{}" }
          }
        ]
      },
      {
        id: "t1",
        order: 3,
        role: "tool" as const,
        // Display stub — what the store projection would rebuild from.
        text: full.slice(0, 200),
        createdAt: 3,
        toolCallId: "call-1"
      }
    ];

    const resolved = resolveHistoryAfterConversationTruncate({
      liveHistory: live,
      retainedStoreMessages: retainedStoreMessages as AgentState["messages"],
      coldStartState: {
        messages: retainedStoreMessages
      } as unknown as AgentState
    });

    expect(resolved.find((m) => m.role === "tool")?.content).toBe(full);
    expect(resolved.some((m) => m.role === "user" && m.content === "regenerate me")).toBe(false);
  });

  it("falls back to the store projection only when there is no live history", () => {
    const retainedStoreMessages = [
      {
        id: "u1",
        order: 1,
        role: "user" as const,
        text: "hello",
        createdAt: 1
      }
    ];
    const resolved = resolveHistoryAfterConversationTruncate({
      liveHistory: null,
      retainedStoreMessages: retainedStoreMessages as AgentState["messages"],
      coldStartState: {
        messages: retainedStoreMessages
      } as unknown as AgentState
    });
    expect(resolved).toEqual([{ role: "user", content: "hello" }]);
  });
});

describe("a harness note on a cold start", () => {
  it("reaches the model as a user message; a plain notice stays the user's", () => {
    const state = {
      messages: [
        { id: "m1", order: 1, createdAt: 1, role: "user", text: "ask sess-b to run e2e" },
        { id: "m2", order: 2, createdAt: 2, role: "assistant", text: "asked" },
        {
          id: "m3",
          order: 3,
          createdAt: 3,
          role: "system",
          text: "“Release notes” sent no reply to your request: its run failed.",
          modelText: "Session sess-b sent no reply to your request: its run failed.",
          noticeKind: "session_request_unanswered"
        },
        { id: "m4", order: 4, createdAt: 4, role: "system", text: "↻ Resuming task…" }
      ]
    } as unknown as AgentState;
    expect(toProviderHistoryMessages(state, 10)).toEqual([
      { role: "user", content: "ask sess-b to run e2e" },
      { role: "assistant", content: "asked" },
      { role: "user", content: "Session sess-b sent no reply to your request: its run failed." }
    ]);
  });
});
