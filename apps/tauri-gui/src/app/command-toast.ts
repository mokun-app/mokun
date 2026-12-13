/**
 * A refused user action surfaces as an error toast naming what did not
 * happen and why, so it never reads as done (`command-outcome.ts`).
 */

import type { CommandOutcome } from "../application/command-outcome.js";
import { showToast } from "../application/toast-store.js";
import { uiText } from "../i18n/ui-text.js";

type Refused = Extract<CommandOutcome, { kind: "refused" }>;

export function toastRefused(
  key:
    | "sessions.errors.rename"
    | "sessions.errors.create"
    | "sessions.errors.delete"
    | "sessions.errors.update",
  refused: Refused
): void {
  const reason = refused.reason || uiText("app.domain.unknownError");
  showToast(uiText(key, { reason }), { isError: true });
}

/** For actions whose own sentence would only restate the button: the runtime's reason alone. */
export function toastReason(refused: Refused): void {
  showToast(refused.reason || uiText("app.domain.unknownError"), { isError: true });
}
