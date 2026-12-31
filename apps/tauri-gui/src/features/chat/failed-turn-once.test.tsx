// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { INITIAL_CHAT_STREAM_STATE } from "../../application/chat-stream-reducer.js";
import { INITIAL_CHAT_STORE_VIEW } from "../../application/chat-store-view.js";
import { ChatView } from "./ChatView.js";
import type { ComposerSendResult } from "./Composer.js";

afterEach(cleanup);

const commands = {
  composerReady: true,
  onSend: async (): Promise<ComposerSendResult> => ({ ok: true, queued: false }),
  onCancel: async (): Promise<void> => {},
  onResume: async (): Promise<void> => {},
  queueActions: {
    remove: async (): Promise<void> => {},
    edit: async (): Promise<boolean> => true,
    hold: () => () => {},
    steer: async () => ({ success: true })
  },
  attachments: [],
  attachmentActions: {
    attachFiles: () => {},
    reject: () => {},
    retry: () => {},
    remove: () => {},
    adoptAdmitted: () => ({ ok: true as const })
  },
  onDismissError: () => {},
  actions: {
    onCopy: () => {},
    onRegenerate: () => {},
    onEdit: () => {},
    onRewind: () => {},
    onFork: () => {}
  }
};

const failure = {
  id: "n1",
  order: 2,
  createdAt: 0,
  role: "system",
  text: "Provider unreachable: Nothing is listening.",
  noticeKind: "run_failed",
  noticeArgs: { title: "Provider unreachable", summary: "Nothing is listening.", icon: "offline" }
};

function failedTurn(messages: unknown[]) {
  return (
    <ChatView
      mode="light"
      view={{
        ...INITIAL_CHAT_STORE_VIEW,
        focusedSessionId: "s1",
        connection: "ready",
        stream: {
          ...INITIAL_CHAT_STREAM_STATE,
          messages: messages as never,
          scalars: { generationPhase: "failed", canResumeGeneration: true }
        }
      }}
      {...commands}
    />
  );
}

const asked = { id: "u1", order: 1, createdAt: 0, role: "user", text: "Say hello again." };

describe("a failed turn", () => {
  it("says the failure once, with one action", () => {
    render(failedTurn([asked, failure]));
    expect(screen.getAllByText(/Provider unreachable/)).toHaveLength(1);
    expect(screen.getAllByText(/Nothing is listening/)).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Continue" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Resume generation" })).toBeNull();
  });

  it("keeps the resume bar where no failure row offers Continue", () => {
    render(failedTurn([asked]));
    expect(screen.getByRole("button", { name: "Resume generation" })).toBeDefined();
  });
});
