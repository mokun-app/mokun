import { emailDraftFromArgs } from "../../../agent/presentation/email-draft.js";

/**
 * `draft_email`. The step's presentation carries the card (built from the same
 * args); the result only confirms. Null when `name` is not handled here.
 */
export function handleEmailDraftTool(name: string, args: Record<string, unknown>): string | null {
  if (name !== "draft_email") return null;
  const draft = emailDraftFromArgs(args);
  if (!draft) {
    return JSON.stringify({ success: false, error: "draft_email requires a subject or a body." });
  }
  return JSON.stringify({
    success: true,
    note: "The user sees this as an editable e-mail card with an Open-in-Mail button. Do not repeat the e-mail text in your answer; say at most one short line about it."
  });
}
