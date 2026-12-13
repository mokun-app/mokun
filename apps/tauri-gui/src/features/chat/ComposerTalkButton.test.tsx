// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { fakeTalkApi } from "../talk/talk-test-kit.js";
import { ComposerTalkButton } from "./ComposerTalkButton.js";
import { useTalkComposer, useTalkFailure } from "./use-talk-composer.js";

const kit = vi.hoisted(() => ({ api: null as unknown }));

vi.mock("../../application/speech/use-talk-mode.js", () => ({
  useTalkMode: () => kit.api
}));

beforeEach(() => {
  kit.api = fakeTalkApi({ state: { stage: "off", availability: { kind: "available" } } });
});
afterEach(cleanup);

describe("ComposerTalkButton", () => {
  it("is a labelled button that starts talk mode", () => {
    const onStart = vi.fn();
    render(<ComposerTalkButton mode="light" onStart={onStart} />);
    const button = screen.getByRole("button", { name: "Speak" });
    expect(button.getAttribute("title")).toBe("Talk with Mokun out loud");
    fireEvent.click(button);
    expect(onStart).toHaveBeenCalledOnce();
  });
});

describe("ComposerTalkButton, speech not startable", () => {
  it("stays as a dimmed lock with the reason, and does not start", () => {
    const onStart = vi.fn();
    render(<ComposerTalkButton mode="light" onStart={onStart} unavailableReason="No voices." />);
    const button = screen.getByRole("button", { name: "Speak" });
    expect(button.getAttribute("title")).toBe("No voices.");
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(onStart).not.toHaveBeenCalled();
  });
});

describe("useTalkComposer", () => {
  it("offers the button where speech can start in the open chat", () => {
    const { result } = renderHook(() => useTalkComposer({ ready: true, sessionId: "chat-1" }));
    expect(result.current.startable).toBe(true);
    result.current.start();
    expect((kit.api as ReturnType<typeof fakeTalkApi>).start).toHaveBeenCalledOnce();
  });

  it("draws a disabled button with the reason where speech cannot start", () => {
    const noVoices = fakeTalkApi({
      state: { stage: "off", availability: { kind: "unavailable", reason: "no-voices" } }
    });
    kit.api = noVoices;
    const { result } = renderHook(() => useTalkComposer({ ready: true, sessionId: "chat-1" }));
    expect(result.current.visible).toBe(true);
    expect(result.current.startable).toBe(false);
    expect(result.current.reason).toMatch(/voice/i);
    const notReady = renderHook(() => useTalkComposer({ ready: false, sessionId: "chat-1" }));
    expect(notReady.result.current.startable).toBe(false);
    expect(notReady.result.current.reason).not.toBeNull();
  });

  it("is absent without a chat or while a session runs", () => {
    expect(
      renderHook(() => useTalkComposer({ ready: true, sessionId: null })).result.current.visible
    ).toBe(false);
    kit.api = fakeTalkApi({ state: { stage: "running" } });
    const running = renderHook(() => useTalkComposer({ ready: true, sessionId: "chat-1" }));
    expect(running.result.current.visible).toBe(false);
    expect(running.result.current.startable).toBe(false);
  });

  it("keeps why the last session did not start, until it ran again", () => {
    kit.api = fakeTalkApi({
      state: { stage: "off", failure: { kind: "microphone", reason: "permission-denied" } }
    });
    const { result } = renderHook(() => useTalkFailure());
    expect(result.current?.message).toMatch(/Microphone access was denied/);
    kit.api = fakeTalkApi({
      state: { stage: "running", failure: { kind: "microphone", reason: "permission-denied" } }
    });
    expect(renderHook(() => useTalkFailure()).result.current).toBeNull();
  });
});
