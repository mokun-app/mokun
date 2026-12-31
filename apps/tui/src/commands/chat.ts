/** The running conversation: stop, continue, edit, rewind, queue, plan. */

import {
  availableActionsFor,
  type MessageActionKind
} from "../../../tauri-gui/src/application/message-actions.js";
import {
  APPROVAL_MODES,
  approvalModeChrome,
  type ApprovalMode
} from "../../../tauri-gui/src/domain/approval-mode.js";
import { readChatMessage, type ChatMessage } from "../../../tauri-gui/src/domain/presentation.js";

import type { App, Command } from "../app.js";
import { showAttachments } from "../attach.js";
import { cleanText, original } from "../runtime/sanitize.js";
import { copyText } from "../ui/clipboard.js";
import { flatRows, Prose } from "../ui/prose.js";
import { openQueue } from "./queue.js";
import { isRecord, str } from "./values.js";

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

/** From the default on, the mode that asks for nothing comes last: one key too many never lands there. */
const MODE_CYCLE: readonly ApprovalMode[] = ["accept-edits", "plan", "ask", "full-auto"];

export function cycleMode(app: App): void {
  const at = MODE_CYCLE.indexOf(app.view().approvalMode);
  const next = MODE_CYCLE[(at + 1) % MODE_CYCLE.length]!;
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
  pick: (turn: OfferedTurn) => void,
  first: Array<{ label: string; run: () => void }> = []
): void {
  const items = turns.map((turn) => ({
    label: turn.message.text.split("\n")[0] ?? "",
    run: () => {
      app.closeAll();
      pick(turn);
    }
  }));
  app.list({ title, items: [...first, ...items], empty: "No message offers this now" });
}

/** Asks what happens to the changed files; rejects where the person goes back. */
function askRestore(app: App, files: string[]): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const answer = (restore: boolean) => () => {
      close();
      resolve(restore);
    };
    const { close } = app.list(
      {
        title: "Files changed since this message",
        lead: fileRows(files),
        filter: false,
        escape: "back",
        items: [
          { label: "Restore the files, then send", run: answer(true) },
          { label: "Keep the files and send", run: answer(false) }
        ]
      },
      () => reject(new Error("Not sent"))
    );
  });
}

function edit(app: App): void {
  pickTurn(app, "Edit which message?", offeredTurns(app, "edit"), ({ message }) => {
    const restorable = Boolean(message.checkpointRunId);
    const stays = !restorable && changedFrom(messages(app), message.id).length > 0;
    const label = `Editing an earlier message${stays ? " · file changes stay" : ""}`;
    app.compose(label, original(message).text, async (text) => {
      const files = restorable ? changedFrom(messages(app), message.id) : [];
      const restoreFiles = files.length > 0 && (await askRestore(app, files));
      await app.call("editUserMessage", {
        messageId: message.id,
        text,
        attachments: app.draft.ids(),
        keepOriginalAttachments: true,
        ...(restoreFiles ? { restoreFiles } : {})
      });
      app.draft.files = [];
    });
  });
}

function fork(app: App): void {
  // The end of an answer is the point before the next message: one row per message.
  const turns = offeredTurns(app, "fork").filter((turn) => turn.message.role === "user");
  pickTurn(app, "Fork before which message?", turns, ({ message }) =>
    app.attempt(async () => {
      const fork = await app.call("forkSession", { messageId: message.id });
      if (!isRecord(fork)) return;
      if (typeof fork.draft === "string")
        app.handBack(str(fork.sessionId), editableText(fork.draft));
      app.say(
        fork.filesLeftOut
          ? "Forked. Attach the message's files again."
          : "Forked. Change it and send."
      );
    })
  );
}

/** Text as the runtime sent it, without what a terminal would obey; tabs stay. */
export const editableText = (text: string): string => text.split("\t").map(cleanText).join("\t");

function rawText(app: App, id: string): string {
  const shown = app.view().stream.messages.find((raw) => readChatMessage(raw)?.id === id);
  return editableText(shown ? (readChatMessage(original(shown))?.text ?? "") : "");
}

/** Files named where a restore is offered; the rest is counted. @provenance design */
const NAMED_FILES = 8;

/** The files the turns from `from` on changed, as far as the runtime's turns name them. */
function changedFrom(all: readonly ChatMessage[], from: string): string[] {
  const later = all.slice(all.findIndex((message) => message.id === from));
  return [
    ...new Set(
      later.flatMap((message) =>
        (message.turnPresentation?.filesChanged?.files ?? []).map((file) => file.path)
      )
    )
  ];
}

function fileRows(files: string[]): string[] {
  const more = files.length - NAMED_FILES;
  return [
    ...files.slice(0, NAMED_FILES).map((file) => `  ${file}`),
    ...(more > 0 ? [`  +${more} more`] : [])
  ];
}

/** What goes with a rewind to before `from`, as far as the runtime's turns name it. */
export function rewindLead(all: readonly ChatMessage[], from: string): string[] {
  const later = all.slice(all.findIndex((message) => message.id === from));
  const count = later.filter(
    (message) =>
      (message.role === "user" || message.role === "assistant") &&
      message.audience !== "control" &&
      message.text.trim()
  ).length;
  const files = changedFrom(all, from);
  const removed = `Removes ${count} message${count === 1 ? "" : "s"}.`;
  if (!files.length) return [removed, "Restores the files as they were before this message."];
  return [
    removed,
    `Restores ${files.length} file${files.length === 1 ? "" : "s"}:`,
    ...fileRows(files)
  ];
}

/** The way back from the last rewind, while the runtime still offers it. */
function undoRewindItems(app: App): Array<{ label: string; run: () => void }> {
  if (!messages(app).some((message) => message.actions?.includes("undoRewind"))) return [];
  return [
    {
      label: "Undo the last rewind",
      run: () => {
        app.closeAll();
        app.attempt(() => app.call("undoRewind", {}), "Files and messages are back");
      }
    }
  ];
}

function rewind(app: App): void {
  const ask = ({ message }: OfferedTurn): void => {
    const text = rawText(app, message.id);
    app.confirm("Rewind", rewindLead(messages(app), message.id), () =>
      app.attempt(async () => {
        await app.call("rewindTo", { runId: str(message.checkpointRunId) });
        if (!app.prompt?.getExpandedText()) app.prompt?.setText(text);
      }, "Rewound")
    );
  };
  pickTurn(app, "Rewind to before", offeredTurns(app, "rewind"), ask, undoRewindItems(app));
}

function copy(app: App): void {
  const answer = messages(app).findLast(
    (message) =>
      message.role === "assistant" && message.audience !== "control" && message.text.trim()
  );
  if (!answer) return app.say("No answer to copy yet");
  copyText(app.tui.terminal, rawText(app, answer.id));
  app.say("Copied the last answer");
}

/** The plan the runtime waits on; null while there is none. */
export function waitingPlan(app: App): ChatMessage | null {
  const raw = app.view().stream.messages.findLast((message) => message.planApproval === true);
  return raw ? readChatMessage(raw) : null;
}

/** Returns what closes the box again. `onType` where it opened by itself. */
export function openPlan(
  app: App,
  message: ChatMessage,
  onType?: (data: string) => void
): () => void {
  const resolve = (decision: "approve" | "request_changes", feedback?: string) =>
    app.call("resolvePlanApproval", {
      messageId: message.id,
      decision,
      ...(feedback ? { feedback } : {})
    });
  const requestChanges = () =>
    app.compose(
      "Changes to the plan",
      "",
      async (text) => {
        if (!text.trim()) throw new Error("Say what should change");
        await resolve("request_changes", text);
      },
      { done: "Changes requested", escape: "pgup scrolls to it · esc cancels" }
    );
  const prose = new Prose();
  const { close } = app.list({
    title: "Plan",
    filter: false,
    escape: onType ? "later · /plan" : "close",
    ...(onType ? { onType } : {}),
    shown: (width) => flatRows(prose.rows("plan", message.text, width)),
    items: [
      {
        label: "Approve and start",
        run: () => {
          app.closeAll();
          app.attempt(() => resolve("approve"));
        }
      },
      { label: "Request changes…", run: requestChanges }
    ]
  });
  return close;
}

function plan(app: App): void {
  const message = waitingPlan(app);
  if (message) openPlan(app, message);
  else app.say("No plan is waiting");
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
          current: mode === app.view().approvalMode,
          detail: approvalModeChrome(mode).help,
          run: () => {
            app.closeAll();
            app.attempt(() => app.call("setApprovalMode", { mode }));
          }
        }))
      });
    }
  },
  { name: "edit", description: "Change an earlier message and run again", run: edit },
  { name: "fork", description: "New chat from an earlier message", run: fork },
  { name: "rewind", description: "Restore files to before a message", run: rewind },
  { name: "copy", description: "Copy the last answer", run: copy },
  {
    name: "answer",
    description: "Show the waiting question again",
    run: (app) => app.reopenAsk()
  },
  { name: "attach", description: "Add a file or picture to the message", run: showAttachments },
  { name: "queue", description: "Queued follow-ups", run: openQueue },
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
