// @vitest-environment jsdom
import type { LiveTurnPresentation } from "@mokun/runtime/ipc/browser";
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  FOLDER_REFERENCE_TARGET,
  reportFolderReferenceDrag
} from "../../application/folder-reference-drag.js";
import { INITIAL_CHAT_STREAM_STATE } from "../../application/chat-stream-reducer.js";
import type { ChatStoreView } from "../../application/chat-store.js";
import { ChatView } from "./ChatView.js";
import type { ComposerSendResult } from "./Composer.js";

const commands = {
  composerReady: true,
  onSend: async (): Promise<ComposerSendResult> => ({ ok: true, queued: false }),
  onCancel: async (): Promise<void> => {},
  queueActions: {
    remove: async (): Promise<void> => {},
    edit: async (): Promise<boolean> => true,
    hold: () => () => {},
    steer: async (): Promise<{ success: boolean }> => ({ success: true })
  },
  attachments: [],
  attachmentActions: {
    attachFiles: () => {},
    reject: () => {},
    retry: () => {},
    remove: () => {},
    adoptAdmitted: () => ({ ok: true as const })
  },
  onDismissError: () => {}
};

function queued(id: string, text: string): ChatStoreView["composerQueue"][number] {
  return {
    id,
    text,
    attachmentCount: 0,
    steerable: true,
    steerBlockedReason: null,
    steer: false,
    goal: false,
    queuedAt: 1
  };
}

function view(overrides: Partial<ChatStoreView> = {}): ChatStoreView {
  return {
    stream: INITIAL_CHAT_STREAM_STATE,
    focusedSessionId: "s1",
    sessionActivity: {},
    archived: null,
    detailsVersion: 0,
    composerQueue: [],
    approvalMode: "accept-edits",
    incognito: false,
    connection: "ready",
    connectionFailure: null,
    runtimeAttached: false,
    models: {
      activeModel: "test-model",
      activeProvider: null,
      chatThinkingMode: null,
      chatThinkingEffective: null,
      availableModels: ["test-model"]
    },
    pendingPermission: null,
    pendingUserInput: null,
    lastRuntimeError: null,
    sessionListRevision: 0,
    ...overrides
  };
}

const row = { id: "u1", order: 1, createdAt: 0, role: "user", text: "Hello" };

describe("ChatView", () => {
  it("does not carry one chat's scroll position into the next", () => {
    const chat = (sessionId: string) => (
      <ChatView
        mode="light"
        view={view({
          focusedSessionId: sessionId,
          stream: { ...INITIAL_CHAT_STREAM_STATE, messages: [row] }
        })}
        {...commands}
      />
    );
    const { rerender } = render(chat("s1"));
    const transcript = screen.getByLabelText("Transcript");
    Object.defineProperty(transcript, "scrollHeight", { value: 2000, configurable: true });
    Object.defineProperty(transcript, "clientHeight", { value: 400, configurable: true });
    fireEvent.scroll(transcript);
    expect(screen.getByText("Jump to latest")).toBeDefined();
    rerender(chat("s2"));
    expect(screen.queryByText("Jump to latest")).toBeNull();
  });

  it("shows the welcome state when there is nothing to render", () => {
    render(<ChatView mode="light" view={view()} {...commands} />);
    expect(screen.getByRole("button", { name: "Fix a bug" })).toBeDefined();
    expect(screen.queryByLabelText("Transcript")).toBeNull();
  });

  it("frames the one composer with a greeting above and starters below, and keeps it for the first turn", () => {
    const { rerender } = render(
      <ChatView mode="light" view={view()} surface="chat" {...commands} />
    );
    expect(screen.getByRole("heading", { level: 1 })).toBeDefined();
    expect(screen.getByRole("button", { name: "Think it through" })).toBeDefined();
    const field = screen.getByLabelText("Message");
    rerender(
      <ChatView
        mode="light"
        view={view({ stream: { ...INITIAL_CHAT_STREAM_STATE, messages: [row] } })}
        surface="chat"
        {...commands}
      />
    );
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    expect(screen.queryByRole("button", { name: "Think it through" })).toBeNull();
    // The same textarea node: the draft and attachments survive the move.
    expect(screen.getByLabelText("Message")).toBe(field);
  });

  it("renders the timeline for populated transcripts", () => {
    render(
      <ChatView
        mode="dark"
        view={view({ stream: { ...INITIAL_CHAT_STREAM_STATE, messages: [row] } })}
        {...commands}
      />
    );
    expect(screen.getByLabelText("Transcript")).toBeDefined();
    expect(screen.getByText("Hello")).toBeDefined();
  });

  it("keeps the conversation on the ground, empty or shown, without a card", () => {
    const populated = view({ stream: { ...INITIAL_CHAT_STREAM_STATE, messages: [row] } });
    const { unmount } = render(<ChatView mode="light" view={populated} {...commands} />);
    const shown = screen.getByRole("region", { name: "Chat" });
    unmount();
    render(<ChatView mode="light" view={view()} {...commands} />);
    const empty = screen.getByRole("region", { name: "Chat" });
    for (const column of [shown, empty]) {
      expect(column.style.background).toBe("");
      expect(column.style.boxShadow).toBe("");
      expect(column.style.margin).toBe("");
    }
    expect(shown.style.height).toBe(empty.style.height);
  });

  it("keeps the transcript under the reconnect notice instead of blanking", () => {
    render(
      <ChatView
        mode="light"
        view={view({
          stream: {
            ...INITIAL_CHAT_STREAM_STATE,
            messages: [row],
            needsFreshSnapshot: true,
            invalidatedReason: "frame-gap"
          }
        })}
        {...commands}
      />
    );
    expect(screen.getByText(/Reconnecting/)).toBeDefined();
    expect(screen.getByText("Hello")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Fix a bug" })).toBeNull();
  });

  it("shows only the notice when invalidated before the first snapshot", () => {
    render(
      <ChatView
        mode="light"
        view={view({ stream: { ...INITIAL_CHAT_STREAM_STATE, needsFreshSnapshot: true } })}
        {...commands}
      />
    );
    expect(screen.getByText(/Reconnecting/)).toBeDefined();
    expect(screen.queryByRole("button", { name: "Fix a bug" })).toBeNull();
  });

  it("wires the composer with queue state and a connecting gate", () => {
    render(
      <ChatView
        mode="light"
        view={view({ composerQueue: [queued("q1", "next up")] })}
        {...commands}
      />
    );
    // The only queued message is a row at the composer card's top.
    expect(screen.getByLabelText("Queued follow-up").textContent).toContain("next up");
    expect(screen.getByLabelText("Message")).toBeDefined();
  });

  it("renders the live rail while generating with no committed messages", () => {
    render(
      <ChatView
        mode="light"
        view={view({
          stream: {
            ...INITIAL_CHAT_STREAM_STATE,
            scalars: { generating: true },
            liveTurn: withGroups({
              turnId: "live",
              startedAt: 1,
              steps: [
                {
                  id: "s1",
                  kind: "thinking",
                  phase: "running",
                  title: "Thinking",
                  summary: "…",
                  icon: "tool"
                }
              ]
            }) as LiveTurnPresentation
          }
        })}
        {...commands}
      />
    );
    expect(screen.getByLabelText("Working")).toBeDefined();
  });

  describe("drops on the composer", () => {
    /** What the Folder tab reports while a row is held over the composer card, and at its release. */
    const dropRow = (path: string): void => {
      const target = document
        .querySelector(`[${FOLDER_REFERENCE_TARGET}]`)
        ?.getAttribute(FOLDER_REFERENCE_TARGET);
      if (!target) throw new Error("the composer takes no row");
      act(() => reportFolderReferenceDrag({ kind: "over", target }));
      expect(document.querySelector("[data-reference-drop]")).not.toBeNull();
      act(() => reportFolderReferenceDrag({ kind: "drop", target, path }));
      expect(document.querySelector("[data-reference-drop]")).toBeNull();
    };

    it("inserts a Folder-tab row as an @ reference at the caret, not as an attachment", () => {
      const attachFiles = vi.fn();
      render(
        <ChatView
          mode="light"
          view={view()}
          {...commands}
          attachmentActions={{ ...commands.attachmentActions, attachFiles }}
        />
      );
      const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
      fireEvent.change(box, { target: { value: "read now" } });
      box.setSelectionRange(5, 5);
      dropRow("Kunden/Nordlicht GmbH/Angebot.docx");
      expect(screen.queryByRole("status", { name: "Drop files to attach" })).toBeNull();
      expect(box.value).toBe('read @"Kunden/Nordlicht GmbH/Angebot.docx" now');
      expect(box.selectionStart).toBe(43);
      expect(attachFiles).not.toHaveBeenCalled();
    });

    it("inserts a plain path for a folder row at the end of the draft", () => {
      render(<ChatView mode="light" view={view()} {...commands} />);
      const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
      fireEvent.change(box, { target: { value: "see" } });
      box.setSelectionRange(3, 3);
      dropRow("docs/plans");
      expect(box.value).toBe("see @docs/plans ");
    });

    it("still attaches OS files dropped on the chat", () => {
      const attachFiles = vi.fn();
      render(
        <ChatView
          mode="light"
          view={view()}
          {...commands}
          attachmentActions={{ ...commands.attachmentActions, attachFiles }}
        />
      );
      const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
      const file = new File(["a"], "a.txt");
      const dataTransfer = {
        types: ["Files"],
        files: Object.assign([file], { item: (index: number) => (index === 0 ? file : null) }),
        items: [],
        dropEffect: "none"
      };
      fireEvent.drop(box, { dataTransfer });
      expect(attachFiles).toHaveBeenCalledWith([file]);
      expect(box.value).toBe("");
    });
  });
});
