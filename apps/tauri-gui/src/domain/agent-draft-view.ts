/** A `draftAgent` result as the editor's pre-fill reads it. */

import { isRecord } from "./is-record.js";
import {
  readNotifyMode,
  readStrings,
  readTrigger,
  text,
  type AgentNotifyMode,
  type AgentTrigger
} from "./agents.js";

/** One part of a draft that was dropped (`code`: the client words it; `subject`: the offending text). */
export interface AgentDraftWarning {
  code: string;
  subject?: string;
}

/** A `draftAgent` result: the fields of a definition the model proposed, nothing saved. */
export interface AgentDraftView {
  title: string;
  /** Empty when the model's handle was not valid: the user types one. */
  name: string;
  description: string;
  prompt: string;
  triggers: AgentTrigger[];
  tools: string[];
  grants: string[];
  notifyMode: AgentNotifyMode;
  warnings: AgentDraftWarning[];
}

/** A `draftAgent` result; null for a failure (the client falls back to the plain pre-fill). */
export function readAgentDraft(result: unknown): AgentDraftView | null {
  if (!isRecord(result) || result.success !== true || !isRecord(result.draft)) return null;
  const draft = result.draft;
  return {
    title: text(draft.title) ?? "",
    name: text(draft.name) ?? "",
    description: text(draft.description) ?? "",
    prompt: text(draft.prompt) ?? "",
    triggers: (Array.isArray(draft.triggers) ? draft.triggers : [])
      .map(readTrigger)
      .filter((trigger): trigger is AgentTrigger => trigger !== null),
    tools: readStrings(draft.tools),
    grants: readStrings(draft.grants),
    notifyMode: readNotifyMode(draft.notifyMode) ?? "always",
    warnings: (Array.isArray(result.warnings) ? result.warnings : []).flatMap((entry) => {
      const code = isRecord(entry) ? text(entry.code) : undefined;
      if (!isRecord(entry) || !code) return [];
      const subject = text(entry.subject);
      return [{ code, ...(subject ? { subject } : {}) }];
    })
  };
}
