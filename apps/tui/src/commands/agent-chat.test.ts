import { stripVTControlCharacters } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { INITIAL_CHAT_STORE_VIEW } from "../../../tauri-gui/src/application/chat-store-view.js";
import { testHost } from "../test-support/host.js";
import type { ReaderPanel } from "../ui/reader.js";
import { openSubAgent } from "./work.js";

const row = (id: string, order: number, role: string, text: string) => ({
  id,
  order,
  role,
  text,
  createdAt: 0
});
const chat = (messages: object[], extra: object = {}) => ({
  success: true,
  agentId: "heron",
  messages,
  olderAvailable: false,
  generating: true,
  liveTurnPresentation: null,
  streamingText: null,
  streamingReasoning: null,
  ...extra
});

/** A chat whose one agent stands at `status`, with the box of that agent open. */
function opened(status: string, answers: Record<string, unknown>) {
  const run = {
    agentId: "heron",
    name: "Heron",
    agentType: "explore",
    title: "Explain the tide table",
    brief: "Read tide.ts and explain it.",
    status,
    startedAt: Date.now() - 9_000,
    ...(status === "running" ? {} : { endedAt: Date.now(), report: "It lists two tides." }),
    activity: "Read",
    steps: [{ id: "s1", title: "Read", subtitle: "tide.ts", phase: "completed", icon: "read" }]
  };
  const notice = { ...row("start", 1, "system", ""), subAgentRun: run };
  const host = testHost(answers, {
    focusedSessionId: "s1",
    stream: { ...INITIAL_CHAT_STORE_VIEW.stream, messages: [notice] }
  });
  openSubAgent(host.app, "heron");
  const panel = host.boxes.at(-1) as ReaderPanel;
  const shown = () => panel.render(80).map(stripVTControlCharacters).join("\n");
  const looks = () => host.calls.filter(([method]) => method === "fetchSubAgentChat").length;
  return { host, panel, shown, looks };
}

describe("an opened sub-agent", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("shows its chat and what it writes as it writes it", async () => {
    const answers = { fetchSubAgentChat: chat([row("u", 1, "user", "Read tide.ts")]) };
    const { shown, host } = opened("running", answers);
    await vi.advanceTimersByTimeAsync(0);
    expect(shown()).toContain("Read tide.ts");
    expect(shown()).toMatch(/explore · 9s/);
    answers.fetchSubAgentChat = chat([row("u", 1, "user", "Read tide.ts")], {
      streamingText: "Two tides so far"
    });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(shown()).toContain("Two tides so far");
    expect(host.calls[0]).toEqual(["fetchSubAgentChat", { id: "s1", agentId: "heron" }]);
  });

  it("asks once for a finished agent, and not again once closed", async () => {
    const done = chat([row("a", 1, "assistant", "It lists two tides.")], { generating: false });
    const finished = opened("completed", { fetchSubAgentChat: done });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(finished.looks()).toBe(1);

    const working = opened("running", { fetchSubAgentChat: chat([]) });
    await vi.advanceTimersByTimeAsync(2_000);
    const before = working.looks();
    expect(before).toBeGreaterThan(1);
    working.panel.handleInput("\u001b");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(working.looks()).toBe(before);
  });

  it.each([
    ["was stored without its chat", chat([], { generating: false })],
    ["runs in an older runtime", { unknownMethod: true }]
  ])("shows task, steps and report where the agent %s", async (_case, answer) => {
    const { shown } = opened("completed", { fetchSubAgentChat: answer });
    await vi.advanceTimersByTimeAsync(0);
    expect(shown()).toContain("Read tide.ts and explain it.");
    expect(shown()).toContain("✓ Read tide.ts");
    expect(shown()).toContain("It lists two tides.");
  });

  it("is stopped by a key while it works, and not once it is done", async () => {
    const stops = (host: ReturnType<typeof opened>["host"]) =>
      host.calls.filter(([method]) => method === "stopSubAgent");
    const answers = { fetchSubAgentChat: chat([]), stopSubAgent: { success: true } };
    const working = opened("running", answers);
    working.panel.handleInput("\u0004");
    expect(stops(working.host)).toEqual([["stopSubAgent", { id: "s1", agentId: "heron" }]]);

    const finished = opened("completed", answers);
    finished.panel.handleInput("\u0004");
    expect(stops(finished.host)).toEqual([]);
  });
});
