/** The `create_document` result the model reads: warnings, counts, fidelity and the message. */

import { inferDocumentBlockType } from "../../document-block-fields.js";
import { documentBlockInventory } from "../../document-block-inventory.js";
import { parseDocxSpec } from "../../document-block-parse.js";
import { type DocxSpec } from "../../document-writer.js";
import {
  formatDroppedWarning,
  formatIgnoredWarning,
  officeFidelity
} from "../../office-dropped.js";
import {
  appliedPatchReport,
  type OfficeMutateMode,
  type OfficePatchApplied,
  unappliedPatchNote
} from "../../office-sidecar.js";
import {
  docxSpecNoteUnits,
  scanTypedNoteMarkers,
  typedNoteMarkerSummary,
  type TypedNoteMarkerScan
} from "../../office-qa-typed-notes.js";
import { unchangedWriteMessage } from "../../write-result-contract.js";
import { markUnchangedWrite } from "../../write-result-contract.js";
import { coerceArray, coerceObject } from "../../office-table-normalize.js";
import type { PathRedirect } from "../../../workspace/chat-deliverable-path-policy.js";
import { officeFiguresWarning } from "../../document/deliverable-figures-check.js";

/** How typed notes become Word footnotes with this tool: mode "patch" on the spec just written. */
function typedNotePatchFix(scan: TypedNoteMarkerScan): string {
  // Only a "[^n]: …" list, no marker in running text: each note goes onto the paragraph it supports.
  if (scan.at.length === 0) {
    return ' If they are notes: put each on the paragraph it supports (create_document mode "patch", that paragraph\'s block with footnote:"<the note>"), then delete the typed list lines ({index, delete:true}) — Word numbers them.';
  }
  return (
    ` If they are notes: create_document mode "patch", patch:[{index:${scan.at[0] ?? 0}, block:{type:"paragraph", text:"<the text without the marker>", footnote:"<the note>"}}] per paragraph ` +
    "(several notes: footnotes:[…]; at an inline spot: runs:[{text, footnote}]) — Word numbers them." +
    (scan.noteLines.length ? " Then delete the typed list lines ({index, delete:true})." : "")
  );
}

export type DocxIncoming = ReturnType<typeof parseDocxSpec>;

/** What one create_document write produced, for the result the model reads. */
interface DocxWriteOutcome {
  mode: OfficeMutateMode;
  wantsPdf: boolean;
  target: { rel: string; abs: string; redirect?: PathRedirect };
  spec: DocxSpec;
  incoming: DocxIncoming;
  incomingTables: number;
  patchApplied: OfficePatchApplied[];
  extraTocNote: string;
  renderWarnings: string[];
  replacedNote: string;
  bytes: number;
  unchanged: boolean;
}

/** The one warning sentence: everything the model should still fix or know about this write. */
async function documentWarning(
  args: Record<string, unknown>,
  o: DocxWriteOutcome
): Promise<string> {
  const { mode, target, spec, incoming, replacedNote, extraTocNote, renderWarnings } = o;
  // Report-only: the model typed every marker in this spec, so it can still turn them into footnotes.
  const typedNotes = scanTypedNoteMarkers(docxSpecNoteUnits(spec.blocks));
  const typedNoteSummary = typedNoteMarkerSummary(typedNotes, { inventory: true });
  const warning = [
    replacedNote,
    unappliedPatchNote(mode, args),
    typedNoteSummary ? `${typedNoteSummary}${typedNotePatchFix(typedNotes)}` : "",
    formatDroppedWarning(incoming.dropped),
    formatIgnoredWarning(incoming.ignored),
    extraTocNote,
    renderWarnings.length ? `Rendering: ${renderWarnings.join("; ")}.` : "",
    await officeFiguresWarning(target.abs)
  ]
    .filter(Boolean)
    .join(" ");
  return warning;
}

/** How many Word footnotes the written spec carries, on paragraphs and inline runs. */
function countFootnotes(spec: DocxSpec): number {
  // Stated so the model knows its notes became Word footnotes (it rewrote a
  // finished file six times when the result never said so).
  return spec.blocks.reduce(
    (sum, block) =>
      sum +
      (block.footnote ? 1 : 0) +
      (block.footnotes?.length ?? 0) +
      (block.runs?.filter((run) => run.footnote).length ?? 0),
    0
  );
}

/** The blocks the call asked for, those delivered, and the footnote blocks merged into a paragraph. */
function documentBlockCounts(
  args: Record<string, unknown>,
  mode: OfficeMutateMode,
  incoming: DocxIncoming
): { requestedBlocks: number; applied: number; mergedFootnoteBlocks: number } {
  const requestedBlocks =
    mode === "patch"
      ? coerceArray(args.patch ?? args.patches).length
      : coerceArray(args.blocks).length;
  // Delivered = requested minus what was really dropped. Footnote blocks stitched
  // onto their paragraph are delivered (as Word footnotes), not lost — counting
  // the stitched total would read to the model as many blocks dropped.
  const droppedBlocks = incoming.dropped.filter((item) => item.kind === "block").length;
  const applied = mode === "patch" ? requestedBlocks : Math.max(0, requestedBlocks - droppedBlocks);
  const mergedFootnoteBlocks =
    mode === "patch"
      ? 0
      : coerceArray(args.blocks).filter((raw) => coerceObject(raw)?.type === "footnote").length;
  return { requestedBlocks, applied, mergedFootnoteBlocks };
}

/** Requested against delivered blocks and tables. */
function documentFidelity(
  args: Record<string, unknown>,
  o: DocxWriteOutcome,
  requestedBlocks: number,
  applied: number
) {
  const { mode, incoming, incomingTables } = o;
  return officeFidelity(
    {
      blocks: requestedBlocks,
      tables:
        mode === "patch"
          ? 0
          : // A stray `table` key on a heading is not a requested table (it is ignored, and reported).
            coerceArray(args.blocks).filter((raw) => {
              const record = coerceObject(raw);
              return record ? inferDocumentBlockType(record) === "table" : false;
            }).length
    },
    { blocks: applied, tables: incomingTables },
    incoming.dropped
  );
}

/** The `create_document` result JSON: counts, fidelity and the message. */
export async function documentWriteResult(
  args: Record<string, unknown>,
  o: DocxWriteOutcome
): Promise<string> {
  const { mode, wantsPdf, target, spec, incoming, unchanged, bytes, patchApplied } = o;
  const warning = await documentWarning(args, o);
  const tables = spec.blocks.filter((block) => block.table).length;
  const footnoteCount = countFootnotes(spec);
  const inventory = documentBlockInventory(spec.blocks);
  const patchReport = appliedPatchReport(patchApplied, "block");
  const { requestedBlocks, applied, mergedFootnoteBlocks } = documentBlockCounts(
    args,
    mode,
    incoming
  );
  return JSON.stringify(
    markUnchangedWrite(
      {
        success: true,
        path: target.rel,
        ...(target.redirect ? { path_redirected: target.redirect } : {}),
        writtenPaths: [target.rel],
        format: wantsPdf ? "pdf" : "docx",
        bytes: bytes,
        mode,
        status: incoming.dropped.length > 0 ? "partial" : "ok",
        dropped: incoming.dropped,
        ignored: incoming.ignored,
        inventory,
        ...patchReport.fields,
        mutate: {
          requested: requestedBlocks,
          applied,
          total: spec.blocks.length
        },
        _fidelity: {
          ...documentFidelity(args, o, requestedBlocks, applied),
          total: { blocks: spec.blocks.length, tables }
        },
        ...(warning ? { warning } : {}),
        footnotes: footnoteCount,
        message: unchanged
          ? `${unchangedWriteMessage(target.rel)}${warning ? ` WARNING: ${warning}` : ""}`
          : `Created ${wantsPdf ? "PDF" : "DOCX"} (${spec.blocks.length} block(s)${tables ? `, ${tables} styled table(s)` : ""}${footnoteCount ? `, ${footnoteCount} footnote(s)` : ""})${mergedFootnoteBlocks ? ` — ${mergedFootnoteBlocks} footnote block(s) became Word footnotes on the paragraph before them, nothing was dropped` : ""}${mode === "append" ? ` — appended ${applied}, total ${spec.blocks.length}` : ""} at ${target.rel}.${patchReport.sentence}${warning ? ` WARNING: ${warning}` : ""} Mention this path to the user once; do not paste the file contents. Use inventory[].index with mode "patch" to replace/delete/insert.`
      },
      unchanged
    )
  );
}
