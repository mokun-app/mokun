// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import {
  clearComposerDrafts,
  composerDraftOf,
  handBackDraft,
  handBackUnconfirmed,
  unconfirmedDraft
} from "../application/composer-drafts.js";
import type { ChatStore, ShellChatView } from "../application/chat-store.js";
import { runStart, type StartChatPort, type StartRequest } from "../application/start-chat.js";
import { Composer, type ComposerProps } from "../features/chat/Composer.js";
import { StartComposer } from "../features/chat/StartComposer.js";
import { useTranscriptCommands } from "./use-transcript-commands.js";

const NOTE = "This message may already have arrived. Check the chat before sending it again.";

afterEach(() => {
  cleanup();
  clearComposerDrafts();
});

const field = () => screen.getByLabelText("Message") as HTMLTextAreaElement;

function chat(props: Partial<ComposerProps> = {}) {
  return (
    <Composer
      mode="light"
      ready
      generating={false}
      sessionId="new-chat"
      onSend={async () => ({ ok: true, queued: false })}
      onCancel={async () => {}}
      {...props}
    />
  );
}

function port(over: Partial<StartChatPort> = {}): StartChatPort {
  return {
    createSession: vi.fn(async () => ({ sessionId: "new-chat", worktreeError: null })),
    selectModel: async () => {},
    setThinkingMode: async () => {},
    attachStaged: async () => ({ failure: null, ids: [] }),
    send: async () => ({ ok: false, unknown: true }),
    returnText: handBackDraft,
    returnUnconfirmed: handBackUnconfirmed,
    returnFiles: () => {},
    report: () => {},
    hold: (run) => run(),
    ...over
  };
}

describe("a first message without an answer", () => {
  it("is in the new chat's composer with the note, which goes on an edit and on dismiss", () => {
    act(() => handBackUnconfirmed("new-chat", "plant the beans", []));
    render(chat());
    expect(field().value).toBe("plant the beans");
    expect(screen.getByText(NOTE)).toBeTruthy();
    fireEvent.change(field(), { target: { value: "plant the peas" } });
    expect(screen.queryByText(NOTE)).toBeNull();
    fireEvent.change(field(), { target: { value: "plant the beans" } });
    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }));
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(field().value).toBe("plant the beans");
  });

  it("loses the note on send", async () => {
    act(() => handBackUnconfirmed("new-chat", "plant the beans", []));
    const onSend = vi.fn(async () => ({ ok: false, queued: false, reason: "still offline" }));
    render(chat({ onSend }));
    await act(async () => void fireEvent.keyDown(field(), { key: "Enter" }));
    expect(onSend).toHaveBeenCalledOnce();
    expect(screen.queryByText(NOTE)).toBeNull();
  });

  it.each([
    ["the returned draft leaves", "plant the beans", ""],
    ["a changed text stays", "plant the beans tomorrow", "plant the beans tomorrow"]
  ])("when the chat shows the message, %s", (_name, typed, left) => {
    const settleSend = vi.fn();
    const attachments = { prepareSend: vi.fn(), settleSend };
    const view = (messages: unknown[]) =>
      ({
        focusedSessionId: "new-chat",
        stream: { sessionId: "new-chat", messages }
      }) as unknown as ShellChatView;
    const hook = renderHook(
      ({ messages }) =>
        useTranscriptCommands({} as ChatStore, view(messages), attachments, async () => null),
      { initialProps: { messages: [] as unknown[] } }
    );
    act(() => handBackUnconfirmed("new-chat", "plant the beans", ["att-1"]));
    render(chat({ attachments: [] }));
    fireEvent.change(field(), { target: { value: typed } });
    // A message sent from the phone while this one never arrived changes nothing.
    const other = { id: "m1", order: 1, role: "user", text: "water the tomatoes" };
    hook.rerender({ messages: [other] });
    expect(field().value).toBe(typed);
    expect(unconfirmedDraft("new-chat")).not.toBeNull();
    expect(settleSend).not.toHaveBeenCalled();

    hook.rerender({
      messages: [other, { id: "m2", order: 2, role: "user", text: "plant the beans" }]
    });
    expect(field().value).toBe(left);
    expect(unconfirmedDraft("new-chat")).toBeNull();
    expect(settleSend).toHaveBeenCalledWith(["att-1"], { ok: true, queued: false });
  });

  it("is held when the start screen is left while the send runs", async () => {
    let answer: (result: { ok: boolean; unknown: boolean }) => void = () => {};
    const send = vi.fn(
      () => new Promise<{ ok: boolean; unknown: boolean }>((resolve) => (answer = resolve))
    );
    const start = port({ send });
    const home = render(
      <StartComposer
        mode="light"
        surface="chat"
        onStart={(request: StartRequest) => runStart(start, request)}
      />
    );
    fireEvent.change(field(), { target: { value: "plant the beans" } });
    await act(async () => void fireEvent.keyDown(field(), { key: "Enter" }));
    home.unmount();
    await act(async () => answer({ ok: false, unknown: true }));
    expect(composerDraftOf("new-chat")).toBe("plant the beans");
    expect(unconfirmedDraft("new-chat")).not.toBeNull();
  });

  it("leaves the start screen empty, so a second send goes to the chat that was made", async () => {
    const start = port();
    const opened = vi.fn();
    render(
      <StartComposer
        mode="light"
        surface="chat"
        onStart={async (request: StartRequest) => {
          await runStart(start, request);
          opened();
        }}
      />
    );
    fireEvent.change(field(), { target: { value: "plant the beans" } });
    await act(async () => void fireEvent.keyDown(field(), { key: "Enter" }));
    expect(field().value).toBe("");
    // The start resolved, so the host opens the chat; its composer holds the text.
    expect(opened).toHaveBeenCalledOnce();
    expect(composerDraftOf("new-chat")).toBe("plant the beans");
    await act(async () => void fireEvent.keyDown(field(), { key: "Enter" }));
    expect(start.createSession).toHaveBeenCalledOnce();
  });
});
