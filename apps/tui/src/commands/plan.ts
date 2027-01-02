/** The plan the runtime waits on: read it, leave steps out, approve it or ask for changes. */

import type { PlanStepView } from "../../../tauri-gui/src/domain/plan-approval.js";
import { readChatMessage, type ChatMessage } from "../../../tauri-gui/src/domain/presentation.js";

import type { App, Command } from "../app.js";
import { original } from "../runtime/sanitize.js";
import type { ListItem } from "../ui/panel.js";
import { flatRows, Prose } from "../ui/prose.js";

/** Null while there is none. */
export function waitingPlan(app: App): ChatMessage | null {
  const raw = app.view().stream.messages.findLast((message) => message.planApproval === true);
  return raw ? readChatMessage(raw) : null;
}

/** The plan's steps as rows, all ticked at first, and how many an approval takes. */
function stepRows(steps: readonly PlanStepView[], onTick: () => void) {
  const leftOut = new Set<string>();
  const rows = steps.map((step): ListItem => {
    const row: ListItem = { label: `[✓] ${step.title}`, section: "Steps" };
    row.run = () => {
      if (!leftOut.delete(step.id)) leftOut.add(step.id);
      row.label = `[${leftOut.has(step.id) ? " " : "✓"}] ${step.title}`;
      onTick();
    };
    return row;
  });
  return { rows, leftOut, taken: () => steps.length - leftOut.size };
}

/** Returns what closes the box again. `onType` where it opened by itself. */
export function openPlan(
  app: App,
  message: ChatMessage,
  onType?: (data: string) => void
): () => void {
  const resolve = (decision: "approve" | "request_changes", more: object = {}) =>
    app.call("resolvePlanApproval", { messageId: message.id, decision, ...more });
  const requestChanges = () =>
    app.compose(
      "Changes to the plan",
      "",
      async (text) => {
        if (!text.trim()) throw new Error("Say what should change");
        await resolve("request_changes", { feedback: text });
      },
      { done: "Changes requested", escape: "pgup scrolls to it · esc cancels" }
    );
  // The ids go back as the runtime spelled them, not as they were drawn.
  const steps = original(message.planSteps ?? []);
  const approve: ListItem = { label: "Approve and start" };
  const { rows, leftOut, taken } = stepRows(steps, () => {
    approve.label =
      taken() === steps.length
        ? "Approve and start"
        : `Approve ${taken()} of ${steps.length} steps and start`;
  });
  approve.run = () => {
    if (steps.length && !taken()) return app.say("Every step is left out");
    app.closeAll();
    app.attempt(() => resolve("approve", leftOut.size ? { leaveOut: [...leftOut] } : {}));
  };
  const prose = new Prose();
  const { close } = app.list({
    title: "Plan",
    filter: false,
    escape: onType ? "later · /plan" : "close",
    ...(onType ? { onType } : {}),
    ...(rows.length ? { enter: "choose or tick" } : {}),
    keys: rows.length ? [{ key: "space", label: "tick", run: (item) => tick(item, rows) }] : [],
    shown: (width) => flatRows(prose.rows("plan", message.text, width)),
    items: [approve, { label: "Request changes…", run: requestChanges }, ...rows]
  });
  return close;
}

/** Space acts on the steps alone: it never approves. */
function tick(item: ListItem, rows: readonly ListItem[]): void {
  if (rows.includes(item)) item.run?.();
}

function plan(app: App): void {
  const message = waitingPlan(app);
  if (message) openPlan(app, message);
  else app.say("No plan is waiting");
}

export const planCommands: Command[] = [
  { name: "plan", description: "Decide on the proposed plan", run: plan }
];
