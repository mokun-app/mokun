/**
 * create_document — Word (.docx) from a compact JSON spec.
 * Excel lives on create_spreadsheet; PowerPoint on create_presentation.
 * Block exclusivity / inventory: `document-block-parse.ts`.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import { writeFileAtomicAsync } from "../../../utils/atomic-write.js";

import { documentBlockInventory, mergeDocumentBlock } from "../../document-block-inventory.js";
import { overlayDocxMeta, parseBlock, parseDocxSpec } from "../../document-block-parse.js";
import { buildDocx, type DocxSpec } from "../../document-writer.js";
import { resolveChartSources } from "../../chart/chart-source.js";
import { resolveOfficeTemplate } from "./office-template.js";
import type { DocumentBlock } from "../../document-writer-types.js";
import {
  applyIndexedPatch,
  officePatchInsert,
  type OfficeMutateMode,
  type OfficePatchApplied,
  readMutableOfficeSidecar,
  readOfficeRenderBaseline,
  replacedEditsNote,
  resolveOfficeMode,
  saveOfficeSidecar
} from "../../office-sidecar.js";
import { coerceArray, coerceObject } from "../../office-table-normalize.js";
import { titleFileStem } from "../../title-file-stem.js";
import { resolveDeliverableFileTarget } from "../../artifact/write-target.js";
import type { WorkspaceGrant } from "../../sandbox-roots.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";

import { truncate } from "../../../utils/text-utils.js";
import { type DocxIncoming, documentWriteResult } from "./document-write-result.js";
export interface DocumentToolDeps {
  checkpointManager?: { recordBeforeWrite(filePath: string): void };
  /** Workspace grants — default output target + image sources. */
  grants?: readonly WorkspaceGrant[];
}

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
