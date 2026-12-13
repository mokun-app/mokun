// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { EMPTY_CAPTION } from "../../application/speech/talk-caption.js";
import type { TalkModeApi } from "../../application/speech/use-talk-mode.js";
import { TalkStage } from "./TalkStage.js";
import { fakeTalkApi, runtimeState } from "./talk-test-kit.js";

const kit = vi.hoisted(() => ({ api: null as unknown }));

vi.mock("../../application/speech/use-talk-mode.js", () => ({
  useTalkMode: () => kit.api,
  useEndTalkOnUnmount: () => {}
}));

function show(api: TalkModeApi, streamingText: string | null = null, messages: unknown[] = []) {
  kit.api = api;
  return render(
    <TalkStage
      mode="light"
      streamingText={streamingText}
      messages={messages}
      awaitsAnswer={false}
    />
  );
}

beforeEach(() => {
  kit.api = fakeTalkApi();
});
afterEach(cleanup);

describe("TalkStage", () => {
  it("welcomes a conversation that has not started yet", () => {
    show(fakeTalkApi());
    expect(screen.getByText("I’m here. Just start talking.")).toBeTruthy();
    expect(screen.getAllByText("Listening").length).toBeGreaterThan(0);
  });

  it("shows the user's last words, the tool status and the queued note", () => {
    show(
      fakeTalkApi({
        runtime: runtimeState({
          phase: "thinking",
          lastUserText: "What is on my list?",
          status: "Reading todo.md",
          statusIcon: "read"
        }),
        state: { caption: { ...EMPTY_CAPTION, answerQueued: true } }
      })
    );
    expect(screen.getByText("What is on my list?")).toBeTruthy();
    expect(screen.getByText("Reading todo.md")).toBeTruthy();
    expect(screen.getByText("Your last words wait for the answer.")).toBeTruthy();
    expect(screen.queryByText("I’m here. Just start talking.")).toBeNull();
  });

  it("splits the answer into the spoken part, the stretch being spoken and what is to come", () => {
    const text = "First sentence here. Second one follows.";
    show(
      fakeTalkApi({
        runtime: runtimeState({ phase: "speaking", lastUserText: "Hi" }),
        state: {
          caption: { ...EMPTY_CAPTION, chunkBoundaries: [21], heardEnd: 0, messageId: "a1" }
        }
      }),
      text
    );
    const paragraph = document.querySelector("[data-paragraph]")!;
    const spans = [...paragraph.querySelectorAll("span")].map((s) => s.textContent);
    expect(spans).toEqual(["First sentence here. ", "Second one follows."]);
  });

  it("shows the answer of this session once the turn is over", () => {
    show(fakeTalkApi({ runtime: runtimeState({ phase: "listening", lastUserText: "Hi" }) }), null, [
      { id: "a1", order: 1, role: "assistant", text: "Hello again.", talk: { startedAt: 1000 } }
    ]);
    expect(screen.getByText("Hello again.")).toBeTruthy();
  });

  it("lets a tap on the speaking being cut the answer off", () => {
    const api = fakeTalkApi({ runtime: runtimeState({ phase: "speaking" }) });
    show(api, "Talking on and on.");
    fireEvent.click(screen.getByRole("button", { name: "Click to interrupt" }));
    expect(api.interrupt).toHaveBeenCalledOnce();
  });

  it("offers no interrupt button while it is not speaking", () => {
    show(fakeTalkApi());
    expect(screen.queryByRole("button", { name: "Click to interrupt" })).toBeNull();
  });

  it("stops the answer on Escape while speaking and ends the conversation otherwise", () => {
    const speaking = fakeTalkApi({ runtime: runtimeState({ phase: "speaking" }) });
    show(speaking, "Words.");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(speaking.interrupt).toHaveBeenCalledOnce();
    expect(speaking.stop).not.toHaveBeenCalled();
    cleanup();

    const listening = fakeTalkApi();
    show(listening);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(listening.stop).toHaveBeenCalledOnce();
  });

  it("says why it does not listen while it speaks, and how to interrupt", () => {
    show(
      fakeTalkApi({
        runtime: runtimeState({ phase: "speaking" }),
        state: { halfDuplex: true, notice: { kind: "half-duplex" } }
      }),
      "Words."
    );
    expect(screen.getByText(/does not listen while it speaks/)).toBeTruthy();
    expect(screen.getAllByText("Click to interrupt").length).toBeGreaterThan(0);
  });
});
