/** The questions the runtime is waiting on. Wording and scopes come from the runtime. */

import type { PendingPermissionView } from "../../tauri-gui/src/application/interaction-store.js";
import {
  multiSelectSubmission,
  singleChoiceSubmission,
  userInputParams,
  type UserInputSubmission
} from "../../tauri-gui/src/application/user-input-submission.js";

import { isRecord } from "../../tauri-gui/src/domain/is-record.js";

import type { App } from "./app.js";
import { sendIntoRun } from "./commands/queue.js";
import { original } from "./runtime/sanitize.js";
import { diffLines } from "./ui/diff.js";
import type { ListItem } from "./ui/panel.js";

/** Quiet time after the last key before a question may open. @provenance design */
const TYPING_PAUSE_MS = 700;

type Always = PendingPermissionView["presentation"]["alwaysOptions"][number];

/** How a remembered scope is stored: the same mapping the desktop client uses. */
export async function allowAlways(app: App, toolCallId: string, shown: Always): Promise<void> {
  // The scope is stored as the runtime spelled it, not as it was drawn.
  const choice = original(shown);
  if (choice.kind === "path" || choice.kind === "rule" || choice.kind === "mode") {
    const field =
      choice.kind === "path"
        ? "rememberPathPrefix"
        : choice.kind === "rule"
          ? "rememberRule"
          : "rememberMode";
    await app.call("resolvePermission", { allowed: true, toolCallId, [field]: choice.value });
    return;
  }
  try {
    if (choice.kind === "mcpTool") await app.call("allowMcpTools", { toolNames: choice.values });
    else {
      await app.call("addAllowedCommands", {
        prefixes: choice.values,
        ...(choice.scope ? { scope: choice.scope } : {}),
        toolCallId
      });
    }
  } catch (error) {
    // Not saved: refuse rather than let "always" silently mean "once".
    await app.call("resolvePermission", { allowed: false, toolCallId });
    throw error;
  }
  await app.call("resolvePermission", { allowed: true, toolCallId });
}

/** One line per choice: how far it reaches, then what is allowed, which may be cut at its end. */
function alwaysLabel(always: string, choice: Always): string {
  if (choice.group) return `Always · ${choice.shortLabel ?? choice.label}: ${choice.group}`;
  return choice.label === always ? choice.label : `${always}: ${choice.label}`;
}

function openPermission(app: App, ask: PendingPermissionView): () => void {
  const card = ask.presentation;
  const toolCallId = ask.toolCallId;
  const answer = (allowed: boolean) =>
    app.attempt(() => app.call("resolvePermission", { allowed, toolCallId }));
  const lead = [card.subtitle, card.sentence ?? ""].filter(Boolean);
  // The change itself says more than the call's text, and stands in for it.
  const change = card.diff ? (width: number) => diffLines(card.diff!, width) : undefined;
  if (card.preview && !change) lead.push(...(lead.length ? [""] : []), card.preview);
  for (const field of card.fields ?? []) lead.push(`${field.label}: ${field.value}`);
  if (ask.safetyWarning) lead.push("", `! ${ask.safetyWarning}`);
  // Its own box over this one: leaving it comes back here and answers nothing.
  let closeReason: (() => void) | undefined;
  const denyWithReason = () => {
    closeReason = app.ask(
      "What should happen instead?",
      [],
      (reason) => {
        if (!reason.trim()) return;
        app.attempt(async () => {
          try {
            // Before the answer: the denied call ends the step, and the next one reads this.
            await sendIntoRun(app, reason);
          } finally {
            await app.call("resolvePermission", { allowed: false, toolCallId });
          }
        });
      },
      { docked: true }
    );
  };
  const items: ListItem[] = [
    { label: "Allow once", run: () => answer(true) },
    { label: "Deny", run: () => answer(false) },
    { label: "Deny with a reason…", run: denyWithReason },
    ...card.alwaysOptions.map((choice) => ({
      label: alwaysLabel(card.alwaysLabel, choice),
      detail: choice.help,
      run: () => app.attempt(() => allowAlways(app, toolCallId, choice))
    }))
  ];
  // Escape must not answer, which would answer for every client of this chat: it only closes the
  // box. The run keeps waiting and /answer brings the box back.
  const { close } = app.list({
    title: card.title,
    docked: true,
    lead: lead.length ? [...lead, ""] : [],
    ...(change ? { shown: change } : {}),
    items,
    filter: false,
    enter: "answer",
    escape: "later · /answer"
  });
  return () => {
    closeReason?.();
    close();
  };
}

/** Which step of a questionnaire is shown, as the runtime numbers it. */
function stepOf(app: App): number | undefined {
  const raw = app.view().stream.scalars.pendingUserInput;
  return isRecord(raw) && typeof raw.stepIndex === "number" ? raw.stepIndex : undefined;
}

function openQuestion(app: App): () => void {
  const ask = app.view().pendingUserInput!;
  const stepIndex = stepOf(app);
  const send = (submission: UserInputSubmission) => app.attempt(() => answer(submission));
  const answer = (submission: UserInputSubmission) => {
    const move = ask.walk ? (ask.walk.isLast ? "submit" : "next") : undefined;
    return app.call("resolveUserInput", {
      ...userInputParams(ask.id, submission, move),
      // Names the step on screen, so a second client's answer cannot land on the next one.
      ...(stepIndex === undefined ? {} : { stepIndex })
    });
  };
  const cancel = () =>
    app.attempt(() => app.call("resolveUserInput", { id: ask.id, cancelled: true }));
  const typed = () =>
    app.ask(
      ask.question,
      [ask.reason ?? "", ask.fallbackHint ?? ""].filter(Boolean),
      (text) => send({ answer: text, customText: text }),
      { docked: true }
    );
  const lead = [ask.question, ask.reason ?? ""].filter(Boolean);
  const ticked = new Set<string>();
  const items: ListItem[] = ask.options.map((option) => ({
    label: ask.multiSelect ? `[ ] ${option.label}` : option.label,
    ...(option.description ? { detail: option.description } : {}),
    run: () => {
      const options = original(ask.options);
      const submission = ask.multiSelect
        ? multiSelectSubmission(options, ticked.size ? ticked : new Set([option.id]), "")
        : singleChoiceSubmission(original(option));
      if (submission) send(submission);
    }
  }));
  const tick = (index: number) => {
    const [item, option] = [items[index], ask.options[index]];
    if (!item || !option) return;
    const off = ticked.delete(option.id);
    if (!off) ticked.add(option.id);
    item.label = `[${off ? " " : "✓"}] ${option.label}`;
  };
  if (ask.multiSelect) {
    items.forEach((item, index) => (item.click = () => tick(index)));
    items.push({
      label: "Send",
      run: () => {
        const submission = multiSelectSubmission(original(ask.options), ticked, "");
        if (submission) send(submission);
        else app.say("Nothing is ticked");
      }
    });
  }
  if (ask.allowFreeform || !items.length) items.push({ label: "Type an answer…", run: typed });
  if (ask.walk && !ask.walk.isFirst) {
    items.push({
      label: "Back",
      run: () => app.attempt(() => app.call("resolveUserInput", { id: ask.id, back: true }))
    });
  }
  const keys = ask.multiSelect
    ? [{ key: "space", label: "tick", run: (_item: ListItem, index: number) => tick(index) }]
    : [];
  const { panel, close } = app.list({
    title: ["Question", ask.stepLabel ?? ""].filter(Boolean).join(" "),
    docked: true,
    lead: [...lead, ""],
    items,
    keys,
    filter: false,
    enter: "answer",
    escape: "skip"
  });
  panel.options.onCancel = cancel;
  return close;
}

/**
 * Opens and closes the question boxes as the runtime's pending asks come and go. A box the user
 * closed stays closed until the ask changes or `app.reopenAsk` is called.
 */
export function createDialogs(app: App): () => void {
  let shown: { id: string; close: () => void } | null = null;
  let waiting: NodeJS.Timeout | undefined;
  const sync = () => {
    clearTimeout(waiting);
    const view = app.view();
    const permission = view.pendingPermission;
    const question = view.pendingUserInput;
    const id = permission?.toolCallId ?? (question ? `${question.id}:${question.stepLabel}` : null);
    if (id === (shown?.id ?? null)) return;
    shown?.close();
    shown = null;
    if (!id) return;
    // A box that opens under the fingers would take the next enter as its answer.
    const pause = app.lastTyped + TYPING_PAUSE_MS - Date.now();
    if (pause > 0) {
      waiting = setTimeout(sync, pause);
      return;
    }
    app.closeAll();
    shown = { id, close: permission ? openPermission(app, permission) : openQuestion(app) };
  };
  app.reopenAsk = () => {
    if (!app.view().pendingPermission && !app.view().pendingUserInput) {
      return app.say("Nothing is waiting for you");
    }
    shown?.close();
    shown = null;
    app.lastTyped = 0;
    sync();
  };
  return sync;
}
