/** The running conversation: stop, continue, retry, edit, rewind, queue, plan. */

import { availableActionsFor } from "../../../tauri-gui/src/application/message-actions.js";
import { APPROVAL_MODES, approvalModeChrome } from "../../../tauri-gui/src/domain/approval-mode.js";
import {
  readChatMessage,
  type ChatMessage,
  type MessageRuntimeAction as MessageActionKind
} from "../../../tauri-gui/src/domain/presentation.js";

import type { App, Command } from "../app.js";
import { str } from "./values.js";

/** The store's detail reads in the shape its caches take. */
export function detailFetcher(app: App) {
  return async (method: string, params: Record<string, unknown>) => {
    const outcome = await app.store.executeRaw(method, params);
    return outcome.kind === "ok"
      ? { ok: true as const, result: outcome.result }
      : { ok: false as const, error: outcome.message };
  };
}

function messages(app: App): ChatMessage[] {
  return app
    .view()
    .stream.messages.map((raw) => readChatMessage(raw))
    .filter((message): message is ChatMessage => message !== null);
}

export function cycleMode(app: App): void {
  const at = APPROVAL_MODES.indexOf(app.view().approvalMode);
  const next = APPROVAL_MODES[(at + 1) % APPROVAL_MODES.length]!;
  app.attempt(() => app.call("setApprovalMode", { mode: next }));
}

export interface OfferedTurn {
  /** The row the action was offered on. */
  message: ChatMessage;
  /** The user message the runtime's call names: the row itself, or the one an answer replies to. */
  userId: string;
}

/**
 * The rows the runtime offers `kind` on (`message.actions`), newest first. Which rows those are is
 * its rule alone; a running turn offers none.
 */
export function offeredTurns(app: App, kind: MessageActionKind): OfferedTurn[] {
  const generating = app.view().stream.scalars.generating === true;
  const offered: OfferedTurn[] = [];
  let user = "";
  for (const message of messages(app)) {
    if (message.role === "user") user = message.id;
    const userId = message.role === "user" ? message.id : user;
    if (userId && availableActionsFor(message, { generating }).includes(kind)) {
      offered.push({ message, userId });
    }
  }
  return offered.reverse();
}

function pickTurn(
  app: App,
  title: string,
  turns: OfferedTurn[],
  pick: (turn: OfferedTurn) => void
): void {
  const items = turns.map((turn) => ({
    label: turn.message.text.split("\n")[0] ?? "",
    run: () => {
      app.closeAll();
      pick(turn);
    }
  }));
  app.list({ title, items, empty: "No message offers this now" });
}

function retry(app: App): void {
  const [latest] = offeredTurns(app, "regenerate");
  // A code chat offers no regenerate: it rewinds or forks instead.
  if (!latest) return app.say("Nothing to retry here · /rewind or /fork");
  app.attempt(() =>
    app.call("regenerateResponse", {
      userMessageId: latest.userId,
      assistantMessageId: latest.message.id
    })
  );
}

function edit(app: App): void {
  pickTurn(app, "Edit which message?", offeredTurns(app, "edit"), ({ message }) =>
    app.ask("Edit message", [message.text], (text) =>
      app.attempt(() => app.call("editUserMessage", { messageId: message.id, text }))
    )
  );
}

function fork(app: App): void {
  // An answer forks at the same point as its question: one row per point.
  const points = new Map(offeredTurns(app, "fork").map((turn) => [turn.userId, turn]));
  const asked = new Map(messages(app).map((message) => [message.id, message]));
  const turns = [...points.values()].map((turn) => ({
    ...turn,
    message: asked.get(turn.userId) ?? turn.message
  }));
  pickTurn(app, "Fork from", turns, ({ userId }) =>
    app.attempt(() => app.call("forkSession", { userMessageId: userId }), "Forked")
  );
}

function rewind(app: App): void {
  pickTurn(app, "Rewind to before", offeredTurns(app, "rewind"), ({ message }) =>
    app.confirm("Rewind", ["Restores the files and removes later messages."], () =>
      app.attempt(() => app.call("rewindTo", { runId: str(message.checkpointRunId) }), "Rewound")
    )
  );
}

function queue(app: App): void {
  const items = app.view().composerQueue.map((item) => ({
    label: item.text,
    hint: item.steer ? "steering" : "queued",
    run: () => {
      app.closeAll();
      app.ask("Edit queued message", [item.text], (text) =>
        app.attempt(() => app.call("updateComposerQueue", { id: item.id, text }))
      );
    }
  }));
  app.list({
    title: "Queue",
    items,
    empty: "Nothing queued",
    keys: [
      {
        key: "ctrl+s",
        label: "steer",
        run: (_row, index) => {
          const id = app.view().composerQueue[index]?.id;
          app.closeAll();
          if (id) app.attempt(() => app.call("steerComposerQueue", { id }), "Steering");
        }
      },
      {
        key: "ctrl+d",
        label: "remove",
        run: (_row, index) => {
          const id = app.view().composerQueue[index]?.id;
          app.closeAll();
          app.attempt(() => app.call("clearComposerQueue", id ? { id } : undefined), "Removed");
        }
      }
    ]
  });
}

function plan(app: App): void {
  const message = messages(app)
    .filter((entry) => entry.planApproval)
    .at(-1);
  if (!message) return app.say("No plan is waiting");
  const decide = (decision: "approve" | "request_changes", feedback?: string) => {
    app.closeAll();
    app.attempt(() =>
      app.call("resolvePlanApproval", {
        messageId: message.id,
        decision,
        ...(feedback ? { feedback } : {})
      })
    );
  };
  app.list({
    title: "Plan",
    lead: [message.text],
    items: [
      { label: "Approve and start", run: () => decide("approve") },
      {
        label: "Request changes…",
        run: () => app.ask("Request changes", [], (text) => decide("request_changes", text))
      }
    ]
  });
}

export const chatCommands: Command[] = [
  {
    name: "stop",
    description: "Stop the run",
    run: (app) => app.attempt(() => app.call("cancel"))
  },
  {
    name: "continue",
    description: "Resume a paused run",
    run: (app) => app.attempt(() => app.call("resume"))
  },
  {
    name: "mode",
    description: "How much to ask before acting",
    run: (app) => {
      app.list({
        title: "Mode",
        items: APPROVAL_MODES.map((mode) => ({
          label: approvalModeChrome(mode).label,
          detail: approvalModeChrome(mode).help,
          run: () => {
            app.closeAll();
            app.attempt(() => app.call("setApprovalMode", { mode }));
          }
        }))
      });
    }
  },
  { name: "retry", description: "Answer the last message again", run: retry },
  { name: "edit", description: "Change an earlier message and run again", run: edit },
  { name: "fork", description: "New chat from an earlier message", run: fork },
  { name: "rewind", description: "Restore files to before a message", run: rewind },
  {
    name: "answer",
    description: "Show the waiting question again",
    run: (app) => app.reopenAsk()
  },
  { name: "queue", description: "Queued follow-ups", run: queue },
  { name: "plan", description: "Decide on the proposed plan", run: plan },
  {
    name: "older",
    description: "Load earlier messages",
    run: (app) =>
      app.attempt(async () => {
        const first = app.view().stream.messages[0]?.order;
        const id = app.view().focusedSessionId;
        if (id === null || typeof first !== "number") return;
        await app.store.fetchOlderPage(id, first, detailFetcher(app));
      })
  }
];
