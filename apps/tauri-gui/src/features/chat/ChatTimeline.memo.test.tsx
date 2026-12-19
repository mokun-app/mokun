// @vitest-environment jsdom
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ChatTimeline } from "./ChatTimeline.js";

const counts = vi.hoisted(() => ({ stepRows: 0, tail: 0, userRows: 0, frame: 0 }));

// A rail beat reads the MCP host once per real render: the cheapest render counter.
vi.mock("./mcp-app-host.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./mcp-app-host.js")>();
  return {
    ...original,
    useMcpAppHost: () => {
      counts.stepRows += 1;
      return original.useMcpAppHost();
    }
  };
});
// Only the timeline frame measures its width: one call per frame render.
vi.mock("../../ui/primitives/use-element-width.js", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("../../ui/primitives/use-element-width.js")>();
  return {
    ...original,
    useElementWidth: (...args: Parameters<typeof original.useElementWidth>) => {
      counts.frame += 1;
      return original.useElementWidth(...args);
    }
  };
});
vi.mock("./StreamingAnswer.js", () => ({
  StreamingAnswer: ({ text }: { text: string }) => {
    counts.tail += 1;
    return <div data-role="streaming-answer">{text}</div>;
  }
}));
vi.mock("./UserMessageRow.js", () => ({
  MAX_USER_RENDERED_LENGTH: 12_000,
  UserRow: () => {
    counts.userRows += 1;
    return <div data-role="user" />;
  }
}));

const step = (id: string, overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  kind: "tool",
  phase: "completed",
  title: `Step ${id}`,
  summary: `Step ${id}`,
  icon: "terminal",
  toolName: "shell_exec",
  ...overrides
});

const finishedMessages = [
  { id: "u1", order: 1, role: "user", text: "Fix it", createdAt: 0 },
  {
    id: "a1",
    order: 2,
    role: "assistant",
    text: "Done.",
    createdAt: 0,
    turnPresentation: withGroups({ turnId: "t1", startedAt: 1, steps: [step("s1"), step("s2")] })
  }
];

describe("ChatTimeline token frames", () => {
  beforeEach(() => {
    counts.stepRows = 0;
    counts.tail = 0;
    counts.userRows = 0;
    counts.frame = 0;
  });

  it("re-renders only the live tail across 20 flushes, not settled rows or finished steps", () => {
    const { rerender } = render(
      <ChatTimeline
        mode="light"
        messages={finishedMessages}
        liveTurn={null}
        streamingText="a"
        streamRevealMode="instant"
      />
    );
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const initial = { ...counts };
    expect(initial.userRows).toBe(1);
    expect(initial.stepRows).toBeGreaterThan(0);
    for (let i = 2; i <= 21; i++) {
      rerender(
        <ChatTimeline
          mode="light"
          messages={finishedMessages}
          liveTurn={null}
          streamingText={"a".repeat(i)}
          streamRevealMode="instant"
        />
      );
    }
    expect(counts.tail - initial.tail).toBe(20);
    expect(counts.userRows).toBe(initial.userRows);
    expect(counts.frame).toBe(initial.frame);
    expect(counts.stepRows).toBe(initial.stepRows);
  });

  it("leaves the live rail alone while only the answer streams", () => {
    const liveTurn = withGroups({
      turnId: "live",
      startedAt: 1,
      steps: [
        step("s1"),
        {
          id: "think",
          kind: "thinking",
          phase: "running",
          title: "Thinking",
          summary: "…",
          icon: "memory"
        }
      ]
    });
    const messages = finishedMessages.slice(0, 1);
    const props = { mode: "light", messages, liveTurn, streamRevealMode: "instant" } as const;
    const { rerender } = render(<ChatTimeline {...props} streamingText="a" />);
    const initial = { ...counts };
    for (let i = 2; i <= 21; i++) {
      rerender(<ChatTimeline {...props} streamingText={"a".repeat(i)} />);
    }
    expect(counts.tail - initial.tail).toBe(20);
    expect(counts.stepRows).toBe(initial.stepRows);
    expect(counts.userRows).toBe(initial.userRows);
    expect(counts.frame).toBe(initial.frame);
  });

  it("re-renders the live rail for reasoning frames, and only the thinking row", () => {
    const liveTurn = withGroups({
      turnId: "live",
      startedAt: 1,
      steps: [
        step("s1"),
        {
          id: "think",
          kind: "thinking",
          phase: "running",
          title: "Thinking",
          summary: "…",
          icon: "memory"
        }
      ]
    });
    const props = {
      mode: "light",
      messages: finishedMessages.slice(0, 1),
      liveTurn,
      streamRevealMode: "instant"
    } as const;
    const { rerender } = render(
      <ChatTimeline {...props} streamingText={null} streamingReasoning="considering" />
    );
    // A live group is shut: the thought's beat draws once the header is opened.
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    const before = counts.stepRows;
    rerender(
      <ChatTimeline {...props} streamingText={null} streamingReasoning="considering options" />
    );
    expect(counts.stepRows - before).toBe(1);
  });
});
