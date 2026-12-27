/** The questions the runtime is waiting on. Wording and scopes come from the runtime. */

import type { PendingPermissionView } from "../../tauri-gui/src/application/interaction-store.js";
import {
  multiSelectSubmission,
  singleChoiceSubmission,
  userInputParams,
  type UserInputSubmission
} from "../../tauri-gui/src/application/user-input-submission.js";

import type { App } from "./app.js";
import type { ListItem } from "./ui/panel.js";

type Always = PendingPermissionView["presentation"]["alwaysOptions"][number];

/** How a remembered scope is stored: the same mapping the desktop client uses. */
export async function allowAlways(app: App, toolCallId: string, choice: Always): Promise<void> {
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
    else await app.call("addAllowedCommands", { prefixes: choice.values });
  } catch (error) {
    // Not saved: refuse rather than let "always" silently mean "once".
    await app.call("resolvePermission", { allowed: false, toolCallId });
    throw error;
  }
  await app.call("resolvePermission", { allowed: true, toolCallId });
}

function openPermission(app: App, ask: PendingPermissionView): () => void {
  const card = ask.presentation;
  const toolCallId = ask.toolCallId;
  const answer = (allowed: boolean) =>
    app.attempt(() => app.call("resolvePermission", { allowed, toolCallId }));
  const lead = [card.title, card.subtitle, card.sentence ?? ""].filter(Boolean);
  if (card.preview) lead.push("", card.preview);
  for (const field of card.fields ?? []) lead.push(`${field.label}: ${field.value}`);
  if (ask.safetyWarning) lead.push("", `! ${ask.safetyWarning}`);
  const items: ListItem[] = [
    { label: "Allow once", run: () => answer(true) },
    { label: "Deny", run: () => answer(false) },
    ...card.alwaysOptions.map((choice) => ({
      label:
        choice.label === card.alwaysLabel ? choice.label : `${card.alwaysLabel}: ${choice.label}`,
      detail: choice.help,
      run: () => app.attempt(() => allowAlways(app, toolCallId, choice))
    }))
  ];
  // Escape must not answer: the run keeps waiting and the next frame reopens the question.
  const { panel, close } = app.list({
    title: "Permission",
    lead: [...lead, ""],
    items,
    escape: "deny"
  });
  panel.options.onCancel = () => answer(false);
  return close;
}

function openQuestion(app: App): () => void {
  const ask = app.view().pendingUserInput!;
  const send = (submission: UserInputSubmission) => {
    const move = ask.walk ? (ask.walk.isLast ? "submit" : "next") : undefined;
    app.attempt(() => app.call("resolveUserInput", userInputParams(ask.id, submission, move)));
  };
  const cancel = () =>
    app.attempt(() => app.call("resolveUserInput", { id: ask.id, cancelled: true }));
  const typed = () =>
    app.ask(ask.question, [ask.reason ?? "", ask.fallbackHint ?? ""].filter(Boolean), (text) =>
      send({ answer: text, customText: text })
    );
  const lead = [ask.question, ask.reason ?? "", ask.stepLabel ?? ""].filter(Boolean);
  const ticked = new Set<string>();
  const items: ListItem[] = ask.options.map((option) => ({
    label: option.label,
    ...(option.description ? { detail: option.description } : {}),
    run: () => {
      const submission = ask.multiSelect
        ? multiSelectSubmission(ask.options, ticked, "")
        : singleChoiceSubmission(option);
      if (submission) send(submission);
    }
  }));
  if (ask.allowFreeform || !items.length) items.push({ label: "Type an answer…", run: typed });
  if (ask.walk && !ask.walk.isFirst) {
    items.push({
      label: "Back",
      run: () => app.attempt(() => app.call("resolveUserInput", { id: ask.id, back: true }))
    });
  }
  const keys = ask.multiSelect
    ? [
        {
          key: "tab",
          label: "tick",
          run: (item: ListItem, index: number) => {
            const option = ask.options[index];
            if (!option) return;
            if (ticked.delete(option.id)) item.label = option.label;
            else {
              ticked.add(option.id);
              item.label = `✓ ${option.label}`;
            }
          }
        }
      ]
    : [];
  const { panel, close } = app.list({
    title: "Question",
    lead: [...lead, ""],
    items,
    keys,
    escape: "skip"
  });
  panel.options.onCancel = cancel;
  return close;
}

/** Opens and closes the question boxes as the runtime's pending asks come and go. */
export function createDialogs(app: App): () => void {
  let shown: { id: string; close: () => void } | null = null;
  return () => {
    const view = app.view();
    const permission = view.pendingPermission;
    const question = view.pendingUserInput;
    const id = permission?.toolCallId ?? (question ? `${question.id}:${question.stepLabel}` : null);
    if (id === (shown?.id ?? null)) return;
    shown?.close();
    shown = null;
    if (!id) return;
    app.closeAll();
    shown = { id, close: permission ? openPermission(app, permission) : openQuestion(app) };
  };
}
