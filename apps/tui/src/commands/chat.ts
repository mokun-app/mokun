/** The running conversation: stop, continue, retry, edit, rewind, queue, plan. */

import { APPROVAL_MODES, approvalModeChrome } from "../../../tauri-gui/src/domain/approval-mode.js";
import { readChatMessage, type ChatMessage } from "../../../tauri-gui/src/domain/presentation.js";

import type { App, Command } from "../app.js";
import { str } from "./values.js";

function messages(app: App): ChatMessage[] {
  return app
    .view()
    .stream.messages.map((raw) => readChatMessage(raw))
    .filter((message): message is ChatMessage => message !== null);
}

function lastUser(app: App): ChatMessage | undefined {
  return messages(app)
    .filter((message) => message.role === "user")
    .at(-1);
}

export function cycleMode(app: App): void {
  const at = APPROVAL_MODES.indexOf(app.view().approvalMode);
  const next = APPROVAL_MODES[(at + 1) % APPROVAL_MODES.length]!;
  app.attempt(() => app.call("setApprovalMode", { mode: next }));
}

function pickTurn(app: App, title: string, pick: (message: ChatMessage) => void): void {
  const items = messages(app)
    .filter((message) => message.role === "user")
    .reverse()
    .map((message) => ({
      label: message.text.split("\n")[0] ?? "",
      run: () => {
        app.closeAll();
        pick(message);
      }
    }));
  app.list({ title, items, empty: "No messages yet" });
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
  {
    name: "retry",
    description: "Answer the last message again",
    run: (app) => {
      const user = lastUser(app);
      const answer = messages(app)
        .filter((entry) => entry.role === "assistant")
        .at(-1);
      if (!user || !answer) return app.say("Nothing to retry");
      app.attempt(() =>
        app.call("regenerateResponse", {
          userMessageId: user.id,
          assistantMessageId: answer.id
        })
      );
    }
  },
  {
    name: "edit",
    description: "Change an earlier message and run again",
    run: (app) =>
      pickTurn(app, "Edit which message?", (message) =>
        app.ask("Edit message", [message.text], (text) =>
          app.attempt(() => app.call("editUserMessage", { messageId: message.id, text }))
        )
      )
  },
  {
    name: "fork",
    description: "New chat from an earlier message",
    run: (app) =>
      pickTurn(app, "Fork from", (message) =>
        app.attempt(() => app.call("forkSession", { userMessageId: message.id }), "Forked")
      )
  },
  {
    name: "rewind",
    description: "Restore files to before a message",
    run: (app) =>
      pickTurn(app, "Rewind to before", (message) =>
        app.confirm("Rewind", ["Restores the files and removes later messages."], () =>
          app.attempt(
            () => app.call("rewindTo", { runId: str(message.checkpointRunId) }),
            "Rewound"
          )
        )
      )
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
        await app.store.fetchOlderPage(id, first, async (method, params) => {
          const outcome = await app.store.executeRaw(method, params);
          return outcome.kind === "ok"
            ? { ok: true, result: outcome.result }
            : { ok: false, error: outcome.message };
        });
      })
  }
];
