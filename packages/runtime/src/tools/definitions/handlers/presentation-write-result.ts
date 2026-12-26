/** The `create_presentation` result the model reads: warnings, counts, fidelity and the message. */

import {
  formatDroppedWarning,
  formatIgnoredWarning,
  officeFidelity,
  type OfficeDroppedItem,
  type OfficeIgnoredItem
} from "../../office-dropped.js";
import {
  appliedPatchReport,
  type OfficePatchApplied,
  unappliedPatchNote,
  type OfficeMutateMode
} from "../../office-sidecar.js";
import { unchangedWriteMessage } from "../../write-result-contract.js";
import { markUnchangedWrite } from "../../write-result-contract.js";
import { coerceArray } from "../../office-table-normalize.js";
import type { PathRedirect } from "../../../workspace/chat-deliverable-path-policy.js";
import { officeFiguresWarning } from "../../document/deliverable-figures-check.js";
import type { PresentationSpec } from "../../presentation/presentation-generator-types.js";

const SLIDE_IGNORED_HINT =
  "One layout per slide — put table/quote/columns/image on their own slides.";

/** The result's warning sentence: the notes that say something, in order. */
function presentationWarning(notes: ReadonlyArray<string | undefined>): string {
  return notes.filter(Boolean).join(" ");
}

/** What one create_presentation write produced, for the result the model reads. */
interface PptxWriteOutcome {
  mode: OfficeMutateMode;
  target: { rel: string; abs: string; redirect?: PathRedirect };
  incoming: PresentationSpec;
  incomingCount: number;
  dropped: OfficeDroppedItem[];
  ignored: OfficeIgnoredItem[];
  patchDropped: OfficeDroppedItem[];
  patchApplied: OfficePatchApplied[];
  replacedNote: string;
  templateNote: string;
  result: { outputPath: string; slideCount: number };
  unchanged: boolean;
}

/** The `create_presentation` result JSON: counts, fidelity and the message. */
export async function presentationWriteResult(
  args: Record<string, unknown>,
  o: PptxWriteOutcome
): Promise<string> {
  const { presentationSlideInventory } =
    await import("../../presentation/presentation-spec-normalizer.js");
  const { mode, target, incoming, dropped, ignored, result, unchanged, patchApplied } = o;
  const warning = presentationWarning([
    o.replacedNote,
    unappliedPatchNote(mode, args),
    formatDroppedWarning(dropped),
    formatIgnoredWarning(ignored, { unit: "slide", hint: SLIDE_IGNORED_HINT }),
    o.templateNote,
    await officeFiguresWarning(target.abs)
  ]);
  const requestedSlides =
    mode === "patch"
      ? coerceArray(args.patch ?? args.patches).length
      : coerceArray(args.slides).length;
  const applied = mode === "patch" ? requestedSlides - o.patchDropped.length : o.incomingCount;
  const inventory = presentationSlideInventory(incoming.slides);
  const patchReport = appliedPatchReport(patchApplied, "slide");
  return JSON.stringify(
    markUnchangedWrite(
      {
        success: true,
        outputPath: result.outputPath,
        path: target.rel,
        ...(target.redirect ? { path_redirected: target.redirect } : {}),
        writtenPaths: [target.rel],
        slideCount: result.slideCount,
        mode,
        status: dropped.length > 0 ? "partial" : "ok",
        dropped,
        ignored,
        inventory,
        ...patchReport.fields,
        mutate: {
          requested: requestedSlides,
          applied,
          total: incoming.slides.length
        },
        _fidelity: {
          ...officeFidelity({ slides: requestedSlides }, { slides: applied }, dropped),
          total: { slides: incoming.slides.length }
        },
        ...(warning ? { warning } : {}),
        message: unchanged
          ? `${unchangedWriteMessage(target.rel)}${warning ? ` WARNING: ${warning}` : ""}`
          : `Presentation saved to ${result.outputPath} (${result.slideCount} slides)${mode === "append" ? ` — appended ${applied}, total ${incoming.slides.length}` : ""}.${patchReport.sentence}${warning ? ` WARNING: ${warning}` : ""} Use inventory[].index with mode "patch" to replace/delete/insert.`
      },
      unchanged
    )
  );
}
