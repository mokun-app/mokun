/**
 * The confirm card of "describe -> draft" (`draftAgent`): what the model
 * proposed as plain lines to read, and the pre-fill that becomes the editor
 * (Edit) or the saved definition (Create). The runtime validated every field;
 * a part that did not validate is already dropped and listed as a warning.
 */

import { uiText } from "../i18n/ui-text.js";
import {
  blankAgentDraft,
  checkAgentDraft,
  type AgentDraft,
  type AgentPrefill
} from "./agent-editor.js";
import type { AgentDraftView } from "./agent-draft-view.js";

/**
 * Longest instruction excerpt on the card.
 * @provenance design Four or five lines of the prose font.
 */
const EXCERPT_MAX = 320;

export interface DraftConfirmView {
  title: string;
  /** The handle the agent would get (empty: the user picks one in the editor). */
  handle: string;
  /** One line per trigger, in the runtime's wording; empty = only on `@`. */
  triggers: string[];
  excerpt: string;
  /** The grants as one sentence (the runtime's), empty while it is not known. */
  grantsSummary: string;
  warnings: string[];
}

export function instructionExcerpt(prompt: string): string {
  const letters = Array.from(prompt.trim());
  return letters.length <= EXCERPT_MAX
    ? letters.join("")
    : `${letters.slice(0, EXCERPT_MAX - 1).join("")}…`;
}

const WARNING_CODES = [
  "name_invalid",
  "description_missing",
  "prompt_missing",
  "trigger_dropped",
  "tool_unknown",
  "grant_dropped",
  "grant_unknown",
  "grant_needs_explicit",
  "notify_invalid"
] as const;
type WarningCode = (typeof WARNING_CODES)[number];

function isWarningCode(code: string): code is WarningCode {
  return (WARNING_CODES as readonly string[]).includes(code);
}

/** A dropped part in words; a code a newer runtime adds reads as the generic line. */
export function draftWarningText(code: string, subject: string | undefined): string {
  return isWarningCode(code)
    ? uiText(`agents.draft.warning.${code}`, { subject: subject ?? "" })
    : uiText("agents.draft.warning.other", { subject: subject ?? code });
}

/** `handle` is the runtime's free one for the draft (`suggestAgentName`); "" while it is not known. */
export function buildDraftConfirm(
  draft: AgentDraftView,
  words: { triggers: readonly string[]; grantsSummary: string; handle: string }
): DraftConfirmView {
  return {
    title: draft.title || draft.name,
    handle: words.handle,
    triggers: [...words.triggers],
    excerpt: instructionExcerpt(draft.prompt),
    grantsSummary: words.grantsSummary,
    warnings: draft.warnings.map((warning) => draftWarningText(warning.code, warning.subject))
  };
}

/** The editor's pre-fill for a draft (Edit); the cursor lands in the part Create is missing. */
export function prefillFromDraft(draft: AgentDraftView, handle: string): AgentPrefill {
  const fill = draftFill(draft, handle);
  const missing = checkAgentDraft(blankAgentDraft("project", fill)).blocking;
  return {
    ...fill,
    ...(missing === "handle" || missing === "prompt" ? { focus: missing } : {})
  };
}

function draftFill(draft: AgentDraftView, handle: string): AgentPrefill {
  return {
    ...(draft.title ? { title: draft.title } : {}),
    ...(handle ? { handle } : {}),
    ...(draft.description ? { description: draft.description } : {}),
    prompt: draft.prompt,
    ...(draft.tools.length > 0 ? { tools: draft.tools } : {}),
    ...(draft.triggers.length > 0 ? { triggers: draft.triggers } : {}),
    grants: draft.grants,
    notifyMode: draft.notifyMode
  };
}

/** The draft to save for Create, or null when the editor must settle a part first (no handle, no instructions). */
export function draftToCreate(draft: AgentDraftView, handle: string): AgentDraft | null {
  const ready = blankAgentDraft("project", draftFill(draft, handle));
  return checkAgentDraft(ready).blocking === null ? ready : null;
}
