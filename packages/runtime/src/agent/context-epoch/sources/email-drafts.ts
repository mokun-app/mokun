/**
 * `mokun/email-drafts` — the e-mail cards of this chat as the user left them.
 * History holds only the text the model drafted; without this source "make it
 * shorter" works on that text and drops what the user changed in the card.
 */

import type { AgentState } from "../../../contracts/agent-state.js";
import type { EmailDraftFields } from "../../presentation/email-draft.js";
import type { AmbientInputStore } from "../ambient-inputs.js";
import { defineContextSource } from "../source.js";
import { UNAVAILABLE } from "../types.js";

export const MOKUN_EMAIL_DRAFTS_KEY = "mokun/email-drafts";

export interface EditedEmailDraft extends EmailDraftFields {
  editedAt: number;
}

/** The newest edits are the ones a next message can mean. */
const MAX_TOLD_DRAFTS = 3; // @provenance cap

/** The drafts the user edited, latest edit last; null when there is none. */
export function editedEmailDrafts(messages: AgentState["messages"]): EditedEmailDraft[] | null {
  const edited = messages.flatMap((message) => {
    const draft = message.presentation?.emailDraft;
    if (draft?.editedAt === undefined) return [];
    const { to, cc, bcc, subject, body, editedAt } = draft;
    return [{ to, cc, bcc, subject, body, editedAt }];
  });
  if (edited.length === 0) return null;
  return edited.sort((a, b) => a.editedAt - b.editedAt).slice(-MAX_TOLD_DRAFTS);
}

function renderDraft({ editedAt: _editedAt, ...fields }: EditedEmailDraft): string {
  return JSON.stringify(fields);
}

function renderDrafts(drafts: readonly EditedEmailDraft[]): string {
  if (drafts.length === 0) return "";
  return [
    "[EMAIL DRAFTS] The user edited these e-mail cards after you drafted them. This is their current text; " +
      "it replaces your version, so keep the user's changes when you revise one:",
    ...drafts.map(renderDraft)
  ].join("\n");
}

/** Only what changed since the last notice: the earlier edits are already in history. */
function renderDraftsUpdate(
  previous: readonly EditedEmailDraft[],
  current: readonly EditedEmailDraft[]
): string {
  const told = new Set(previous.map((draft) => JSON.stringify(draft)));
  return renderDrafts(current.filter((draft) => !told.has(JSON.stringify(draft))));
}

export function createEmailDraftsContextSource(store: AmbientInputStore) {
  return defineContextSource<EditedEmailDraft[]>({
    key: MOKUN_EMAIL_DRAFTS_KEY,
    placement: "chat",
    load: () => store.get().emailDrafts ?? UNAVAILABLE,
    renderBaseline: renderDrafts,
    renderUpdate: renderDraftsUpdate
  });
}
