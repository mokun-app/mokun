/**
 * Permission prompt facts the card still reads itself. Every wording of the
 * card — title, tool label, command preview and the "always" scopes — arrives
 * on `pendingPermission.presentation` from the runtime
 * (`agent/presentation/permission-card.ts`); what may be remembered is decided
 * there too (`agent/permission/permission-ask-policy.ts` withholds prefixes for flagged
 * or sandbox-escalating commands), so this module never widens it.
 */

import type { PendingPermissionView } from "./interaction-store.js";
import { uiText } from "../i18n/ui-text.js";

export function isMcpToolName(toolName: string): boolean {
  return toolName.startsWith("mcp_");
}

/** The runtime's `PermissionAskFlags`. */
export interface AskFlags {
  canAllow: boolean;
  refused: boolean;
  flagged: boolean;
}

/**
 * What may be answered, as the runtime decided it. The raw safety level is read
 * only for a runtime that sends no flags.
 */
export function askFlags(prompt: PendingPermissionView): AskFlags {
  const sent = prompt.presentation;
  const refused = sent.refused ?? prompt.safetyLevel === "secret_write";
  return {
    refused,
    canAllow: sent.canAllow ?? !refused,
    flagged: sent.flagged ?? prompt.safetyWarning !== undefined
  };
}

/** Second line under a safety warning. */
export function safetyFootnote(prompt: PendingPermissionView): string {
  return askFlags(prompt).refused
    ? uiText("interactions.permission.refusedFootnote")
    : uiText("interactions.permission.unrememberableFootnote");
}
