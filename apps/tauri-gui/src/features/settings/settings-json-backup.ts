/**
 * Preferences JSON export/import helpers (Swift Advanced Backup section).
 * API keys are blanked via the canonical `API_KEY_FIELDS` contract — never
 * written into the file. Import merges through `updateSettings`.
 */

import { API_KEY_FIELDS } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";

/** Blank secret fields and strip custom-slot apiKey values for export. */
export function redactSettingsForJsonExport(
  settings: Record<string, unknown>
): Record<string, unknown> {
  const safe: Record<string, unknown> = { ...settings };
  for (const field of API_KEY_FIELDS) {
    safe[field] = "";
  }
  const slots = safe.customProviders;
  if (Array.isArray(slots)) {
    safe.customProviders = slots.map((slot) => {
      if (!slot || typeof slot !== "object" || Array.isArray(slot)) return slot;
      const copy = { ...(slot as Record<string, unknown>) };
      copy.apiKey = "";
      return copy;
    });
  }
  return safe;
}

/** Pretty-print JSON for the save dialog (keys blanked, no secrets). */
export function serializeSettingsJson(settings: Record<string, unknown>): string {
  return `${JSON.stringify(redactSettingsForJsonExport(settings), null, 2)}\n`;
}

/** Parse a user-picked preferences file; rejects non-object JSON. */
export function parseSettingsJson(raw: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(uiText("settings.jsonBackup.notObject"));
  }
  return parsed as Record<string, unknown>;
}
