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
  uniqueAgentHandle,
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

/**
 * The handle a draft would be saved under: the model's, made unique here, else the runtime's
 * suggestion for the title (`suggestAgentName`, already unique; "" while it is not known).
 */
export function draftHandle(
  draft: AgentDraftView,
  existing: readonly string[],
  suggested = ""
): string {
  return draft.name ? uniqueAgentHandle(draft.name, existing) : suggested;
}

export function buildDraftConfirm(
  draft: AgentDraftView,
  existing: readonly string[],
  words: { triggers: readonly string[]; grantsSummary: string; suggestedName?: string }
): DraftConfirmView {
  return {
    title: draft.title || draft.name,
    handle: draftHandle(draft, existing, words.suggestedName),
    triggers: [...words.triggers],
    excerpt: instructionExcerpt(draft.prompt),
    grantsSummary: words.grantsSummary,
    warnings: draft.warnings.map((warning) => draftWarningText(warning.code, warning.subject))
  };
}

/** The editor's pre-fill for a draft (Edit); the cursor lands in the part Create is missing. */
export function prefillFromDraft(
  draft: AgentDraftView,
  existing: readonly string[],
  suggested = ""
): AgentPrefill {
  const fill = draftFill(draft, existing, suggested);
  const missing = checkAgentDraft(blankAgentDraft("project", fill), existing).blocking;
  return {
    ...fill,
    ...(missing === "handle" || missing === "prompt" ? { focus: missing } : {})
  };
}

function draftFill(
  draft: AgentDraftView,
  existing: readonly string[],
  suggested: string
): AgentPrefill {
  const handle = draftHandle(draft, existing, suggested);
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
export function draftToCreate(
  draft: AgentDraftView,
  existing: readonly string[],
  suggested = ""
): AgentDraft | null {
  const ready = blankAgentDraft("project", draftFill(draft, existing, suggested));
  return checkAgentDraft(ready, existing).blocking === null ? ready : null;
}
