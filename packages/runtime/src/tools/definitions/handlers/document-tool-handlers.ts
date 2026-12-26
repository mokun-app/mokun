/**
 * create_document — Word (.docx) from a compact JSON spec.
 * Excel lives on create_spreadsheet; PowerPoint on create_presentation.
 * Block exclusivity / inventory: `document-block-parse.ts`.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import { writeFileAtomicAsync } from "../../../utils/atomic-write.js";

import { inferDocumentBlockType } from "../../document-block-fields.js";
import { documentBlockInventory, mergeDocumentBlock } from "../../document-block-inventory.js";
import { overlayDocxMeta, parseBlock, parseDocxSpec } from "../../document-block-parse.js";
import { buildDocx, type DocxSpec } from "../../document-writer.js";
import { resolveChartSources } from "../../chart/chart-source.js";
import { resolveOfficeTemplate } from "./office-template.js";
import type { DocumentBlock } from "../../document-writer-types.js";
import {
  formatDroppedWarning,
  formatIgnoredWarning,
  officeFidelity
} from "../../office-dropped.js";
import {
  applyIndexedPatch,
  appliedPatchReport,
  officePatchInsert,
  type OfficeMutateMode,
  type OfficePatchApplied,
  readMutableOfficeSidecar,
  readOfficeRenderBaseline,
  replacedEditsNote,
  resolveOfficeMode,
  unappliedPatchNote,
  saveOfficeSidecar
} from "../../office-sidecar.js";
import {
  docxSpecNoteUnits,
  scanTypedNoteMarkers,
  typedNoteMarkerSummary,
  type TypedNoteMarkerScan
} from "../../office-qa-typed-notes.js";
import { markUnchangedWrite, unchangedWriteMessage } from "../../tool-effects.js";
import { coerceArray, coerceObject, titleFileStem } from "../../office-table-normalize.js";
import { resolveDeliverableFileTarget } from "../../artifact/write-target.js";
import type { PathRedirect } from "../../../workspace/chat-deliverable-path-policy.js";
import { officeFiguresWarning } from "../../document/deliverable-figures-check.js";
import type { WorkspaceGrant } from "../../sandbox-roots.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

import { truncate } from "../../../utils/text-utils.js";
export interface DocumentToolDeps {
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
  /** Workspace grants — default output target + image sources. */
  grants?: readonly WorkspaceGrant[];
}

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

type DocxIncoming = ReturnType<typeof parseDocxSpec>;

/** The refusal when the call asks a Word tool for a spreadsheet; undefined when it is a Word call. */
function wordOnlyRefusal(args: Record<string, unknown>): string | undefined {
  if (args.format === "xlsx" || (typeof args.path === "string" && /\.xlsx$/i.test(args.path))) {
    return "create_document is Word (.docx) only. Use create_spreadsheet for Excel (.xlsx).";
  }
  if (coerceArray(args.sheets).length > 0 && coerceArray(args.blocks).length === 0) {
    return "create_document is Word (.docx) only. Pass `blocks` here, or call create_spreadsheet with `sheets`.";
  }
  return undefined;
}

/** Where the file lands: Word or print PDF (one document spec, two renderers). */
function resolveDocxTarget(
  args: Record<string, unknown>,
  workspaceRoot: string,
  deps: DocumentToolDeps,
  mode: OfficeMutateMode
) {
  const title = typeof args.title === "string" ? truncate(args.title.trim(), 200, "") : "";
  const explicitPath = typeof args.path === "string" && args.path.trim() ? args.path.trim() : "";
  const wantsPdf =
    asScalarString(args.format).toLowerCase() === "pdf" || /\.pdf$/i.test(explicitPath);
  const extension = wantsPdf ? ".pdf" : ".docx";
  const requestedPath = explicitPath || `documents/${titleFileStem(title, "document")}${extension}`;
  const withExtension = requestedPath.toLowerCase().endsWith(extension)
    ? requestedPath
    : `${requestedPath.replace(/\.(?:docx|pdf)$/i, "")}${extension}`;
  const target = resolveDeliverableFileTarget(
    withExtension,
    {
      workspaceRoot,
      ...(deps.grants ? { grants: deps.grants } : {})
    },
    { explicit: Boolean(explicitPath), mode: mode === "create" ? "create" : "update" }
  );
  return { target, wantsPdf };
}

/** `append` / `patch`: the incoming blocks merged into the spec stored beside the file. */
async function mergeIntoSidecar(
  mode: OfficeMutateMode,
  target: ReturnType<typeof resolveDeliverableFileTarget>,
  incoming: DocxIncoming,
  args: Record<string, unknown>
): Promise<
  | { error: string }
  | { incoming: DocxIncoming; patchApplied: OfficePatchApplied[]; extraTocNote: string }
> {
  const mutable = await readMutableOfficeSidecar<DocxSpec>(target, "docx", "create_document");
  if ("error" in mutable) return { error: mutable.error };
  const { sidecar } = mutable;
  if (mode === "append") {
    const sidecarHasToc = sidecar.spec.blocks.some((block) => Boolean(block.toc));
    const incomingHasToc = incoming.blocks.some((block) => Boolean(block.toc));
    const extraTocNote =
      sidecarHasToc && incomingHasToc
        ? "Document already has a TOC; this call added another. Omit toc on append unless you want a second field."
        : "";
    return {
      incoming: {
        ...overlayDocxMeta(sidecar.spec, incoming, args),
        blocks: [...sidecar.spec.blocks, ...incoming.blocks],
        dropped: incoming.dropped,
        ignored: incoming.ignored
      },
      patchApplied: [],
      extraTocNote
    };
  }
  const patches = coerceArray(args.patch ?? args.patches).map((entry) => {
    const record = coerceObject(entry);
    const parsed = record
      ? parseBlock(record.block ?? record, incoming.theme, Number(record.index) || 0)
      : null;
    const insert = officePatchInsert(record?.insert);
    const item = parsed?.block ?? undefined;
    return {
      index: typeof record?.index === "number" ? record.index : -1,
      delete: record?.delete === true,
      ...(insert ? { insert } : {}),
      ...(item
        ? { item, merge: (previous: DocumentBlock) => mergeDocumentBlock(previous, item) }
        : {})
    };
  });
  const patched = applyIndexedPatch(
    sidecar.spec.blocks,
    patches,
    "block",
    (block) => documentBlockInventory([block])[0]?.preview
  );
  return {
    incoming: {
      ...overlayDocxMeta(sidecar.spec, incoming, args),
      blocks: patched.items,
      dropped: [...incoming.dropped, ...patched.dropped],
      ignored: incoming.ignored
    },
    patchApplied: patched.applied,
    extraTocNote: ""
  };
}

/** The document bytes: Word, or the print PDF; an error string when the PDF renderer is missing. */
async function renderDocxBuffer(
  spec: DocxSpec,
  args: Record<string, unknown>,
  renderCtx: { workspaceRoot: string; grants: readonly WorkspaceGrant[] },
  wantsPdf: boolean,
  renderWarnings: string[]
): Promise<{ buffer: Buffer } | { error: string }> {
  const template = await resolveOfficeTemplate(args.template, spec.template, renderCtx);
  if ("error" in template) return { error: template.error };
  if (template.ref && template.parts) {
    spec.template = template.ref;
    const t = template.parts.theme;
    spec.theme = {
      ...(t.bodyFont ? { font: t.bodyFont } : {}),
      ...(t.accent ? { headerFill: t.accent } : {}),
      ...spec.theme
    };
  }
  const buffer = wantsPdf
    ? await (
        await import("../../document-writer-html.js")
      ).renderDocxSpecPdf(spec, renderCtx, renderWarnings)
    : await buildDocx(spec, {
        ...renderCtx,
        warnings: renderWarnings,
        ...(template.parts?.wordStyles ? { externalStyles: template.parts.wordStyles } : {})
      });
  if (!buffer) {
    return {
      error:
        "PDF export needs the bundled Chromium renderer, which is not available here. Create the document as .docx instead."
    };
  }
  return { buffer };
}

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

/** The `create_document` result JSON: counts, fidelity and the message. */
async function documentWriteResult(
  args: Record<string, unknown>,
  o: DocxWriteOutcome
): Promise<string> {
  const { mode, wantsPdf, target, spec, incoming, unchanged, bytes, patchApplied, incomingTables } =
    o;
  const warning = await documentWarning(args, o);
  const tables = spec.blocks.filter((block) => block.table).length;
  // Stated so the model knows its notes became Word footnotes (it rewrote a
  // finished file six times when the result never said so).
  const footnoteCount = spec.blocks.reduce(
    (sum, block) =>
      sum +
      (block.footnote ? 1 : 0) +
      (block.footnotes?.length ?? 0) +
      (block.runs?.filter((run) => run.footnote).length ?? 0),
    0
  );
  const inventory = documentBlockInventory(spec.blocks);
  const patchReport = appliedPatchReport(patchApplied, "block");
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
          ...officeFidelity(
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
          ),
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

export async function handleDocumentTool(
  name: string,
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: DocumentToolDeps
): Promise<string | null> {
  if (name !== "create_document") return null;
  const fail = (error: string) => JSON.stringify({ success: false, error });

  try {
    const refusal = wordOnlyRefusal(args);
    if (refusal) return fail(refusal);
    const mode = resolveOfficeMode(args.mode, args);
    const { target, wantsPdf } = resolveDocxTarget(args, workspaceRoot, deps, mode);

    await resolveChartSources(args, ["blocks", "patch", "patches"], {
      workspaceRoot,
      grants: deps.grants ?? []
    });
    let incoming = parseDocxSpec(args);
    let patchApplied: OfficePatchApplied[] = [];
    const incomingTables = incoming.blocks.filter((block) => Boolean(block.table)).length;
    let extraTocNote = "";
    if (mode === "append" || mode === "patch") {
      const merged = await mergeIntoSidecar(mode, target, incoming, args);
      if ("error" in merged) return fail(merged.error);
      ({ incoming, patchApplied, extraTocNote } = merged);
    }
    if (incoming.blocks.length === 0) {
      return fail(
        'create_document needs `blocks`: [{type:"heading"|"paragraph"|"toc"|…, …}]. Use runs[].footnote for inline markers; block footnote/footnotes are paragraph-end. Scholarly lists are their own static blocks (figureList, bibliography, index).'
      );
    }

    const spec: DocxSpec = { ...incoming };
    delete (spec as { dropped?: unknown }).dropped;
    delete (spec as { ignored?: unknown }).ignored;
    const renderWarnings: string[] = [];
    const rendered = await renderDocxBuffer(
      spec,
      args,
      { workspaceRoot, grants: deps.grants ?? [] },
      wantsPdf,
      renderWarnings
    );
    if ("error" in rendered) return fail(rendered.error);
    const { buffer } = rendered;
    const baseline = await readOfficeRenderBaseline(target);
    const replacedNote = mode === "create" ? replacedEditsNote(baseline) : "";
    deps.checkpointManager?.recordBeforeWrite(target.checkpointPath);
    await writeFileAtomicAsync(target.abs, buffer, { followSymlinks: true });
    const { unchanged } = await saveOfficeSidecar(
      target,
      "docx",
      spec,
      deps.checkpointManager,
      baseline
    );
    return await documentWriteResult(args, {
      mode,
      wantsPdf,
      target,
      spec,
      incoming,
      incomingTables,
      patchApplied,
      extraTocNote,
      renderWarnings,
      replacedNote,
      bytes: buffer.length,
      unchanged
    });
  } catch (error) {
    return fail(unknownErrorMessage(error, "create_document failed"));
  }
}
