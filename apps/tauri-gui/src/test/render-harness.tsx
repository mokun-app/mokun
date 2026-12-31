/**
 * Deterministic component harness: a real `ChatStore` over `FakeTransport`
 * rendered through `ChatView`. Tests script exact wire series and assert the
 * composed UI — no native window, no network. Browser dev entry for the chat
 * alpha until the Rust bridge lands.
 */

import type { JSX } from "react";
import { ChatStore, useChatStoreView, type ChatStoreView } from "../application/chat-store.js";
import { composerQueueActionsFor } from "../application/composer-queue-actions.js";
import { ChatView } from "../features/chat/ChatView.js";
import { planApprovalActions } from "../features/chat/PlanApprovalCard.js";
import { FakeTransport } from "./fake-runtime.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { ChatAttachmentActions } from "../features/chat/Attachments.js";

const NO_ATTACHMENT_ACTIONS: ChatAttachmentActions = {
  attachFiles: () => {},
  reject: () => {},
  retry: () => {},
  remove: () => {},
  adoptAdmitted: () => ({ ok: true as const })
};

export interface LiveChatHarness {
  store: ChatStore;
  transport: FakeTransport;
  view: () => ChatStoreView;
}

export function createLiveChat(connectionId = "fake-conn-1"): LiveChatHarness {
  const transport = new FakeTransport(connectionId);
  const store = new ChatStore(transport);
  return { store, transport, view: () => store.getSnapshot() };
}

export function LiveChatView({
  harness,
  mode
}: {
  harness: LiveChatHarness;
  mode: ThemeMode;
}): JSX.Element {
  const view = useChatStoreView(harness.store);
  const ready = harness.store.connectionStatus() === "ready";
  return (
    <ChatView
      mode={mode}
      view={view}
      composerReady={ready}
      onSend={(text) => harness.store.sendMessage(text)}
      onCancel={() => harness.store.cancelGeneration().then(() => {})}
      queueActions={composerQueueActionsFor(harness.store)}
      onSetApprovalMode={(next) => harness.store.setApprovalMode(next)}
      actions={{
        onCopy: () => {},
        onRegenerate: () => {},
        onEdit: () => {},
        onRewind: () => {},
        onFork: () => {},
        ...planApprovalActions(harness.store, view.approvalMode)
      }}
      attachments={[]}
      attachmentActions={NO_ATTACHMENT_ACTIONS}
      onDismissError={() => harness.store.dismissRuntimeError()}
    />
  );
}
