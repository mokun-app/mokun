/** `edit_document` for PDFs: plan, checkpoint, apply through the PDF engine, verify the result opens. */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import type { EditDocumentOutcome, Raw } from "./edit-document-types.js";
import { pdfHasSignature, pdfPageCount, planPdfOps, runPdfOps, type PdfEngine } from "./pdf-ops.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

/** PDF: plan the ops, checkpoint every file the helper will write, apply, verify. */
export async function editPdfDocument(
  abs: string,
  ops: Raw[],
  options: {
    beforeWrite: (target: string) => void;
    resolveInput?: (ref: string) => string | null;
    pdfEngine?: PdfEngine;
  }
): Promise<EditDocumentOutcome | { error: string }> {
  const plan = await planPdfOps(abs, ops, options.resolveInput ?? (() => null));
  if (plan.ops.length === 0)
    return { kind: "pdf", outputAbs: abs, changes: [], failed: plan.failed, written: false };
  const original = await readFile(abs);
  const signed = await pdfHasSignature(abs).catch((error: unknown) => {
    noteSuppressedError("edit-pdf-document.editPdfDocument", error, "probe");
    return false;
  });
  options.beforeWrite(abs);
  for (const output of plan.outputs) options.beforeWrite(output);
  let result;
  try {
    result = await runPdfOps(abs, abs, plan.ops, options.pdfEngine);
  } catch (error) {
    return { error: `edit_document (PDF): ${unknownErrorMessage(error)}` };
  }
  const failed = [
    ...plan.failed,
    ...result.failed.map((f) => ({
      index: plan.sources[f.index] ?? f.index,
      op: f.op,
      reason: f.reason
    }))
  ];
  if (result.written) {
    // Redaction and flattening leave image-only pages by design, so "opens" is structural: no OCR.
    const opened = await pdfPageCount(abs).then(
      (pages) => (pages > 0 ? null : "no pages"),
      (error: unknown) => unknownErrorMessage(error)
    );
    if (opened) {
      await writeFileAtomicAsync(abs, original);
      return {
        error: `The edited PDF did not open (${opened}); the original was kept. Report this edit as not applied.`
      };
    }
  }
  const notes = [
    ...(result.notes ?? []),
    ...(result.outputs.length
      ? [`New file(s): ${result.outputs.map((o) => path.basename(o)).join(", ")}.`]
      : []),
    ...(signed && result.written
      ? ["The PDF was digitally signed — this edit invalidated the signature; tell the user."]
      : [])
  ];
  return {
    kind: "pdf",
    outputAbs: abs,
    changes: result.changes,
    failed,
    written: result.written,
    ...(notes.length ? { note: notes.join(" ") } : {}),
    extraOutputs: result.outputs
  };
}
