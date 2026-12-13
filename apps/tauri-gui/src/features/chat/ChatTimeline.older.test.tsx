// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { ChatTimeline } from "./ChatTimeline.js";

const messages = [{ id: "u1", order: 1, role: "user", text: "Question", createdAt: 0 }];

function mount(props: { streamingText: string | null; onLoadOlder?: () => Promise<void> }) {
  return (
    <ChatTimeline
      mode="light"
      messages={messages}
      liveTurn={null}
      streamRevealMode="smooth"
      olderAvailable
      {...props}
    />
  );
}

describe("ChatTimeline older pages", () => {
  it("offers the control inside the transcript, also while a turn streams", () => {
    const onLoadOlder = vi.fn(async () => {});
    render(mount({ streamingText: "partial", onLoadOlder }));
    const transcript = screen.getByLabelText("Transcript");
    const button = screen.getByRole("button", { name: "Load earlier messages" });
    expect(transcript.contains(button)).toBe(true);
  });

  it("pages once on arrival at the top and re-arms after leaving it", async () => {
    const onLoadOlder = vi.fn(async () => {});
    render(mount({ streamingText: null, onLoadOlder }));
    const transcript = screen.getByLabelText("Transcript");
    const scrollTo = (top: number) => {
      Object.defineProperty(transcript, "scrollTop", { configurable: true, value: top });
      fireEvent.scroll(transcript);
    };
    scrollTo(0);
    scrollTo(0);
    expect(onLoadOlder).toHaveBeenCalledTimes(1);
    await act(async () => {});
    scrollTo(300);
    scrollTo(0);
    expect(onLoadOlder).toHaveBeenCalledTimes(2);
  });
});

describe("ChatTimeline settling answer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("shows the committed answer after the bound when the reveal cannot advance", () => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const answer = "Auth lives in src/auth.ts and is wired in the router.";
    const committed = [
      ...messages,
      { id: "a1", order: 2, role: "assistant", text: answer, createdAt: 1 }
    ];
    const view = render(mount({ streamingText: answer }));
    view.rerender(
      <ChatTimeline
        mode="light"
        messages={committed}
        liveTurn={null}
        streamingText={null}
        streamRevealMode="smooth"
      />
    );
    expect(document.getElementById("message-a1")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(document.getElementById("message-a1")).not.toBeNull();
  });
  it("holds back exactly the answer that was uncommitted while streaming, by id", () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const earlier = { id: "a0", order: 2, role: "assistant", text: "Earlier reply", createdAt: 1 };
    const base = [...messages, earlier];
    const view = render(
      <ChatTimeline
        mode="light"
        messages={base}
        liveTurn={null}
        streamingText={"word ".repeat(30)}
        streamRevealMode="smooth"
      />
    );
    view.rerender(
      <ChatTimeline
        mode="light"
        messages={[
          ...base,
          {
            id: "a1",
            order: 3,
            role: "assistant",
            text: `${"word ".repeat(30)}and the closing sentence`,
            createdAt: 2
          },
          { id: "s1", order: 4, role: "system", text: "Notice after the answer", createdAt: 3 }
        ]}
        liveTurn={null}
        streamingText={null}
        streamRevealMode="smooth"
      />
    );
    expect(document.getElementById("message-a1")).toBeNull();
    expect(document.getElementById("message-a0")).not.toBeNull();
    expect(document.getElementById("message-s1")).not.toBeNull();
  });

  it("never shows one chat's partial answer as the tail of another chat", () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const view = render(
      <ChatTimeline
        mode="light"
        messages={messages}
        liveTurn={null}
        streamingText="partial answer of chat A"
        sessionId="a"
        streamRevealMode="smooth"
      />
    );
    view.rerender(
      <ChatTimeline
        mode="light"
        messages={[{ id: "u9", order: 1, role: "user", text: "Other", createdAt: 0 }]}
        liveTurn={null}
        streamingText={null}
        sessionId="b"
        streamRevealMode="smooth"
      />
    );
    expect(view.container.querySelector('[data-role="streaming-answer"]')).toBeNull();
    expect(view.container.textContent).not.toContain("partial answer of chat A");
  });
  it("shows a committed answer at once when it does not continue the streamed draft", () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    const view = render(mount({ streamingText: "Checking the router" }));
    view.rerender(
      <ChatTimeline
        mode="light"
        messages={[
          ...messages,
          { id: "a2", order: 2, role: "assistant", text: "In src/auth.ts.", createdAt: 1 }
        ]}
        liveTurn={null}
        streamingText={null}
        streamRevealMode="smooth"
      />
    );
    expect(document.getElementById("message-a2")).not.toBeNull();
    expect(view.container.querySelector('[data-role="streaming-answer"]')).toBeNull();
  });
});
