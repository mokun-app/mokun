import { describe, expect, it } from "vitest";

import {
  renderDerivedContextNotices,
  renderStrictLocalMessageSequence,
  sanitizeProviderMessageSequence
} from "./history-message-sanitizer.js";
import type { ProviderMessage } from "../../../provider/openai-compatible-gateway.js";

/**
 * The mechanism behind audit G4/G5: a guard that rejects a batch must still
 * leave a `tool` answer per call, or the whole turn disappears from the model's
 * view and the guard steers against a state nobody can see.
 */
describe("guard rejections must survive the sanitizer (G4)", () => {
  const assistantWithCalls = (): ProviderMessage => ({
    role: "assistant",
    // Deliberately no `content` — that is exactly how `execute-tools.ts`
    // writes a tool-calling turn.
    tool_calls: [
      {
        id: "call_1",
        type: "function",
        function: { name: "workspace_read", arguments: '{"path":"src/a.ts"}' }
      }
    ]
  });

  it("drops an unanswered tool-calls turn entirely — the failure this guard class had", () => {
    const sanitized = sanitizeProviderMessageSequence([
      { role: "user", content: "fix the bug" },
      assistantWithCalls()
    ]);

    expect(sanitized.some((m) => m.role === "assistant" && m.tool_calls?.length)).toBe(false);
  });

  it("keeps the turn when the guard writes a tool message for the rejected call", () => {
    const sanitized = sanitizeProviderMessageSequence([
      { role: "user", content: "fix the bug" },
      assistantWithCalls(),
      {
        role: "tool",
        tool_call_id: "call_1",
        content: "[NOT RUN: identical call repeated 3 times.]"
      }
    ]);

    const assistant = sanitized.find((m) => m.role === "assistant");
    expect(assistant?.tool_calls?.[0]?.id).toBe("call_1");
    const toolMessage = sanitized.find((m) => m.role === "tool");
    expect(toolMessage?.content).toContain("NOT RUN");
  });

  it("keeps a successful write visible when a sibling call failed (G5)", () => {
    const sanitized = sanitizeProviderMessageSequence([
      { role: "user", content: "create the file" },
      {
        role: "assistant",
        tool_calls: [
          {
            id: "call_write",
            type: "function",
            function: { name: "workspace_create", arguments: '{"path":"src/new.ts"}' }
          },
          {
            id: "call_missing",
            type: "function",
            function: { name: "workspace_verify_project", arguments: "{}" }
          }
        ]
      },
      { role: "tool", tool_call_id: "call_write", content: '{"success":true}' },
      {
        role: "tool",
        tool_call_id: "call_missing",
        content: "Tool workspace_verify_project not found in registry"
      }
    ]);

    const toolIds = sanitized.filter((m) => m.role === "tool").map((m) => m.tool_call_id);
    expect(toolIds).toEqual(["call_write", "call_missing"]);
  });
});

describe("renderDerivedContextNotices (quiet-turn Q9)", () => {
  it("merges trailing project-layer notices into a user boundary", () => {
    const input: ProviderMessage[] = [
      { role: "system", content: "constitution" },
      { role: "user", content: "fix the bug" },
      {
        role: "assistant",
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "edit", arguments: "{}" } }
        ]
      },
      { role: "tool", tool_call_id: "call_1", content: "ok" },
      { role: "system", content: "[WORKSPACE WRITE LEDGER] saved a.ts" },
      { role: "system", content: "## PROJECT MAP (harness-enforced)\nfiles" }
    ];
    const rendered = renderDerivedContextNotices(input);
    expect(rendered.at(-1)?.role).not.toBe("system");
    expect(rendered.some((message) => String(message.content).includes("PROJECT MAP"))).toBe(true);
    expect(rendered.filter((message) => message.role === "system")).toEqual([
      { role: "system", content: "constitution" }
    ]);
    expect(rendered.filter((message) => message.role === "user").length).toBeGreaterThan(1);
  });

  it("ends the opening system messages at the first notice that belongs to this chat", () => {
    const history = (folder: string, question: string): ProviderMessage[] => [
      {
        role: "system",
        content: "<system-reminder>\n[AVAILABLE SKILLS] birds\n</system-reminder>"
      },
      { role: "system", content: `<system-reminder>\n[CHAT FOLDER] ${folder}\n</system-reminder>` },
      { role: "system", content: "## Project Knowledge (from persistent memory)\n- likes tea" },
      { role: "user", content: question }
    ];
    const rendered = renderDerivedContextNotices(history("/chats/a", "Name a bird."));
    expect(rendered.map((message) => message.role)).toEqual(["system", "user", "system", "user"]);

    const strict = (folder: string, question: string) =>
      renderStrictLocalMessageSequence([
        { role: "system", content: "constitution" },
        ...renderDerivedContextNotices(history(folder, question))
      ]);
    const [a, b] = [strict("/chats/a", "Name a bird."), strict("/chats/b", "Count to three.")];
    expect(a.map((message) => message.role)).toEqual(["system", "user"]);
    expect(a[0]).toEqual(b[0]);
    expect(String(a[1]!.content)).toContain("[CHAT FOLDER] /chats/a");
    expect(String(a[1]!.content)).toMatch(/Name a bird\.$/);
  });

  it("renders a notice the same way before and after the next turn lands (byte-stable prefix)", () => {
    const history: ProviderMessage[] = [
      { role: "system", content: "constitution" },
      { role: "user", content: "fix the bug" },
      {
        role: "assistant",
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "edit", arguments: "{}" } }
        ]
      },
      { role: "tool", tool_call_id: "call_1", content: "ok" },
      {
        role: "system",
        content: "<system-reminder>\n[WORKSPACE WRITE LEDGER] saved a.ts\n</system-reminder>"
      }
    ];
    const turnN = renderDerivedContextNotices(history);
    const turnN1 = renderDerivedContextNotices([
      ...history,
      {
        role: "assistant",
        tool_calls: [
          { id: "call_2", type: "function", function: { name: "read", arguments: "{}" } }
        ]
      },
      { role: "tool", tool_call_id: "call_2", content: "a.ts" }
    ]);
    expect(turnN1.slice(0, turnN.length)).toEqual(turnN);
    expect(turnN[4]).toEqual({
      role: "user",
      content: "<system-reminder>\n[WORKSPACE WRITE LEDGER] saved a.ts\n</system-reminder>"
    });
  });

  it("leaves ordinary system messages and an unchanged sequence alone", () => {
    const input: ProviderMessage[] = [
      { role: "system", content: "constitution" },
      { role: "user", content: "fix" },
      { role: "system", content: "provider error" }
    ];
    expect(renderDerivedContextNotices(input)).toBe(input);
  });

  it("preserves memory injection in the trailing suffix", () => {
    const memory = "## Project Knowledge (from persistent memory)\nhouse style";
    const input: ProviderMessage[] = [
      { role: "system", content: "constitution" },
      { role: "user", content: "fix" },
      { role: "system", content: "[PROJECT CONTRACTS]\ndrift" },
      { role: "system", content: memory }
    ];
    const rendered = renderDerivedContextNotices(input);
    expect(rendered.at(-1)).toMatchObject({ role: "system", content: memory });
  });
});

describe("strict-local provider rendering", () => {
  it("relocates late notices after tool batches and keeps storage roles untouched", () => {
    const rendered = renderStrictLocalMessageSequence([
      { role: "system", content: "stable instructions" },
      { role: "user", content: "read the file" },
      {
        role: "assistant",
        tool_calls: [
          { id: "call_1", type: "function", function: { name: "read", arguments: "{}" } }
        ]
      },
      { role: "system", content: "provider error" },
      { role: "tool", tool_call_id: "call_1", content: "file contents" },
      { role: "system", content: "resume marker" },
      { role: "assistant", content: "done" }
    ]);

    expect(rendered.filter((message) => message.role === "system")).toHaveLength(1);
    expect(rendered[0]).toMatchObject({ role: "system", content: "stable instructions" });
    expect(rendered.map((message) => message.role)).toEqual([
      "system",
      "user",
      "assistant",
      "tool",
      "user",
      "assistant"
    ]);
    expect(rendered[4]?.content).toContain("<system-reminder>");
    expect(rendered[4]?.content).toContain("provider error");
    expect(rendered[4]?.content).toContain("resume marker");
  });

  it("merges consecutive same-role user and assistant messages", () => {
    const rendered = renderStrictLocalMessageSequence([
      { role: "system", content: "stable" },
      { role: "user", content: "one" },
      { role: "user", content: "two" },
      { role: "assistant", content: "first" },
      { role: "assistant", content: "second" }
    ]);

    expect(rendered.map((message) => message.role)).toEqual(["system", "user", "assistant"]);
    expect(rendered[1]?.content).toBe("one\n\ntwo");
    expect(rendered[2]?.content).toBe("first\n\nsecond");
  });
});
