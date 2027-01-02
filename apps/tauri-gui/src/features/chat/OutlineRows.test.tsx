// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { JSX } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { ChatTimeline } from "./ChatTimeline.js";
import { aimAtMessage } from "./transcript-aim.js";
import { SideTaskCard, type SideTaskActions } from "./OutlineRows.js";

const sideTask = {
  title: "Add tests",
  summary: "Cover the parser.",
  prompt: "Write tests",
  status: "offered" as const
};

function actions(): SideTaskActions {
  return {
    start: vi.fn(async () => ({ ok: true as const, sessionId: "s-new" })),
    dismiss: vi.fn(async () => ({ ok: true as const })),
    open: vi.fn()
  };
}

describe("SideTaskCard", () => {
  it("starts the task, then offers to open the new chat", async () => {
    const handlers = actions();
    render(<SideTaskCard mode="light" messageId="m1" sideTask={sideTask} actions={handlers} />);
    expect(screen.getByText("Cover the parser.")).toBeTruthy();
    expect(screen.queryByText("Write tests")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Prompt" }));
    expect(screen.getByText("Write tests")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start task" }));
    await waitFor(() => expect(screen.getByText("Started in a new chat")).toBeTruthy());
    expect(handlers.start).toHaveBeenCalledWith("m1");
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(handlers.open).toHaveBeenCalledWith("s-new");
  });

  it("dismisses and renders the dismissed line", async () => {
    const handlers = actions();
    const { rerender } = render(
      <SideTaskCard mode="light" messageId="m1" sideTask={sideTask} actions={handlers} />
    );
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(handlers.dismiss).toHaveBeenCalledWith("m1"));
    rerender(
      <SideTaskCard
        mode="light"
        messageId="m1"
        sideTask={{ ...sideTask, status: "dismissed" }}
        actions={handlers}
      />
    );
    expect(screen.getByText("Suggested task dismissed: Add tests")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("ChatTimeline outline rows", () => {
  const base = { order: 1, createdAt: 0 };
  const tool = { kind: "tool", phase: "completed", summary: "", icon: "read" };
  const messages = [
    { ...base, id: "u1", role: "user", text: "Build it" },
    {
      ...base,
      id: "ch",
      role: "tool",
      text: "",
      toolCallId: "c1",
      presentation: { ...tool, title: "Chapter", chapter: { title: "Scaffolding" } }
    },
    {
      ...base,
      id: "a1",
      role: "assistant",
      text: "Done.",
      turnPresentation: {
        turnId: "t1",
        startedAt: 1,
        steps: [
          {
            id: "s1",
            kind: "tool",
            phase: "completed",
            title: "Chapter",
            summary: "",
            icon: "read",
            toolCallId: "c1"
          }
        ]
      }
    }
  ];

  it("draws the chapter divider instead of its rail step", () => {
    render(<ChatTimeline mode="light" messages={messages} liveTurn={null} streamingText={null} />);
    expect(screen.getByRole("separator", { name: "Chapter: Scaffolding" })).toBeTruthy();
    expect(screen.queryByText("Chapter")).toBeNull();
  });

  it("floats the outline and jumps to an entry", () => {
    const outline = {
      entries: [
        { anchorMessageId: "u1", title: "Build it", kind: "request" },
        { anchorMessageId: "ch", title: "Scaffolding", kind: "chapter" },
        { anchorMessageId: "missing", title: "Later", kind: "chapter" }
      ]
    };
    const scrolled: Element[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this);
    };
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    render(
      <ChatTimeline
        mode="light"
        messages={messages}
        liveTurn={null}
        streamingText={null}
        outline={outline}
      />
    );
    screen.getByRole("navigation", { name: "Conversation outline" });
    fireEvent.click(screen.getByRole("button", { name: "Scaffolding" }));
    expect(scrolled.at(-1)?.id).toBe("message-ch");
  });

  it("opens at the message a search hit aims at, and only in that chat", () => {
    const scrolled: string[] = [];
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this.id);
    };
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    const timeline = (sessionId: string): JSX.Element => (
      <ChatTimeline
        key={sessionId}
        sessionId={sessionId}
        mode="light"
        messages={messages}
        liveTurn={null}
        streamingText={null}
      />
    );
    aimAtMessage("aimed", "u1");
    const { rerender } = render(timeline("other"));
    expect(scrolled).toEqual([]);
    rerender(timeline("aimed"));
    expect(scrolled).toEqual(["message-u1"]);
    act(() => aimAtMessage("aimed", "a1"));
    expect(scrolled).toEqual(["message-u1", "message-a1"]);
    rerender(timeline("other"));
    rerender(timeline("aimed"));
    expect(scrolled).toHaveLength(2);
  });
});
