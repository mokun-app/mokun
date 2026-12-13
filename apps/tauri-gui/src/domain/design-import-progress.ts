/**
 * The runtime's `designSystemImportProgress` scalar as one status line: the
 * phase is an id of a closed set the client words, so an id this build does
 * not know reads as the generic "Importing…".
 */

import { uiText } from "../i18n/ui-text.js";
import { asRecord } from "./is-record.js";

const PHASE_KEYS = {
  reading: "designImport.reading",
  unpacking: "designImport.unpacking",
  converting_figma: "designImport.converting_figma",
  converting_template: "designImport.converting_template",
  rendering_layouts: "designImport.rendering_layouts",
  analyzing: "designImport.analyzing",
  saving: "designImport.saving",
  preview: "designImport.preview"
} as const;

/** The current phase's line; undefined while the runtime has not reported one. */
export function designImportStatus(raw: unknown): string | undefined {
  const phase = asRecord(raw)?.phase;
  if (typeof phase !== "string") return undefined;
  return uiText(
    Object.hasOwn(PHASE_KEYS, phase)
      ? PHASE_KEYS[phase as keyof typeof PHASE_KEYS]
      : "design.picker.importing"
  );
}
