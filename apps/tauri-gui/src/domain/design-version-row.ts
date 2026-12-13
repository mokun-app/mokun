/**
 * How a History row leads: who changed the page and what they did. Mokun's changes carry the request
 * sentence as their label; the user's own carry a fixed English label, so they are worded from their
 * `kind` here. A row without the runtime's `by` and `kind` (an older runtime) keeps its plain "Before:" line.
 */

import { uiText } from "../i18n/ui-text.js";

/** The user's own kinds of change and the words that name them (a tweak is the page's "Controls"). */
const USER_KINDS = {
  edit: "designRefine.version.kind.edit",
  tweak: "actions.controls",
  restore: "designRefine.version.kind.restore",
  copy: "designRefine.version.kind.copy"
} as const;

export function designVersionLead(version: {
  label: string;
  by?: "user" | "mokun" | undefined;
  kind?: string | undefined;
}): string | null {
  if (version.by === "mokun")
    return uiText("designRefine.version.byMokun", { label: version.label });
  if (version.by === "user" && version.kind !== undefined && version.kind in USER_KINDS) {
    const key = USER_KINDS[version.kind as keyof typeof USER_KINDS];
    return uiText("designRefine.version.byYou", { what: uiText(key) });
  }
  return null;
}
