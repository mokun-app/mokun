// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { FIND_IN_THREAD_EVENT, openFindInThread } from "../shell/document-commands.js";
import { useTranscriptFind } from "./use-transcript-find.js";

const messages = [
  { id: "m1", order: 0, role: "user", text: "deploy the app", createdAt: 0 },
  { id: "m2", order: 1, role: "assistant", text: "deploying now", createdAt: 0 }
];

function mount(initial: { sessionId: string | null; messages?: readonly unknown[] }) {
  return renderHook(
    (props: { sessionId: string | null; messages: readonly unknown[] }) =>
      useTranscriptFind({ ...props, enabled: true, olderAvailable: false }),
    { initialProps: { messages, ...initial } }
  );
}

describe("useTranscriptFind", () => {
  it("opens on the command and follows hits only while open", () => {
    const { result, rerender } = mount({ sessionId: "s1" });
    expect(result.current.open).toBe(false);
    act(() => openFindInThread());
    expect(result.current.open).toBe(true);
    act(() => result.current.setQuery("deploy"));
    expect(result.current.matchCount).toBe(2);
    expect(result.current.focusMessageId).toBe("m1");
    act(() => result.current.step(1));
    expect(result.current.focusMessageId).toBe("m2");
    act(() => result.current.dismiss());
    expect(result.current.open).toBe(false);
    expect(result.current.query).toBe("");
    // A later message containing the old query no longer pulls the transcript.
    rerender({
      sessionId: "s1",
      messages: [...messages, { id: "m3", order: 2, role: "user", text: "deploy", createdAt: 0 }]
    });
    expect(result.current.focusMessageId).toBeNull();
  });

  it("clears every bit of find state when the focused session changes", () => {
    const { result, rerender } = mount({ sessionId: "s1" });
    act(() => document.dispatchEvent(new Event(FIND_IN_THREAD_EVENT)));
    act(() => result.current.setQuery("deploy"));
    act(() => result.current.step(1));
    rerender({ sessionId: "s2", messages });
    expect(result.current).toMatchObject({
      open: false,
      query: "",
      index: 0,
      focusMessageId: null
    });
  });

  it("dismisses on Escape", () => {
    const { result } = mount({ sessionId: "s1" });
    act(() => openFindInThread());
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(result.current.open).toBe(false);
  });
});
