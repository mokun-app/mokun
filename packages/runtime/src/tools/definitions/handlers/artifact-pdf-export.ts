/**
 * PDF copy of an HTML artifact or dashboard: the saved page is printed by the browser-verify Chromium, offline,
 * into `<name>.pdf` beside it — checkpointed like every deliverable write.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import { writeFile } from "node:fs/promises";
import path from "node:path";

import { assertBesideArtifact } from "../../artifact/artifact-resolve.js";
import { checkpointSubjectPath } from "../../sandbox-roots.js";

export interface ArtifactPdfResult {
  pdf?: string;
  pdfWarning?: string;
}

/** True when the tool call asked for a PDF copy (`pdf: true` or `export: "pdf"`). */
export function wantsArtifactPdf(args: Record<string, unknown>): boolean {
  return (
    args.pdf === true || args.pdf === "true" || asScalarString(args.export).toLowerCase() === "pdf"
  );
}

export async function exportArtifactPdf(
  workspaceRoot: string,
  abs: string,
  rel: string,
  html: string,
  options: {
    checkpointManager?: { recordBeforeWrite(filePath: string): void } | undefined;
    landscape?: boolean;
  } = {}
): Promise<ArtifactPdfResult> {
  // One PDF path for tool-time copies and user exports (`tools/artifact/artifact-export.ts`).
  const { renderArtifactPdf } = await import("../../artifact/artifact-export.js");
  const pdf = await renderArtifactPdf(html, {
    baseDir: path.dirname(abs),
    landscape: options.landscape ?? true
  });
  if (!pdf)
    return { pdfWarning: "PDF copy not written — the bundled Chromium renderer is not available." };
  const pdfAbs = abs.replace(/\.html?$/i, "") + ".pdf";
  const pdfRel = rel.replace(/\.html?$/i, "") + ".pdf";
  assertBesideArtifact(abs, pdfAbs);
  options.checkpointManager?.recordBeforeWrite(checkpointSubjectPath(pdfAbs, workspaceRoot));
  await writeFile(pdfAbs, pdf);
  return { pdf: pdfRel };
}

/** Merge a PDF export into a save result (JSON object) — path, writtenPaths, warning. */
export function withPdfExport<T extends Record<string, unknown>>(
  result: T,
  exported: ArtifactPdfResult
): T {
  if (exported.pdf) {
    const written = Array.isArray(result.writtenPaths) ? (result.writtenPaths as unknown[]) : [];
    return { ...result, pdf: exported.pdf, writtenPaths: [...written, exported.pdf] };
  }
  return exported.pdfWarning ? { ...result, pdfWarning: exported.pdfWarning } : result;
}
