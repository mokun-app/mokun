/** Writing an edited file: it is re-opened through the document plane, and a broken result is undone. */

import { rm } from "node:fs/promises";

import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { extractDocumentArtifact } from "../document/extract-artifact.js";
import {
  assertDocumentSourceAdmissible,
  DocumentSourceAdmissionError
} from "../document/source-admission.js";

/** Admission refusals that are about the file's size or protection, not about the edit having broken it. */
const UNVERIFIABLE_ADMISSION = new Set<string>([
  "source_too_large",
  "protected",
  "unsafe_archive",
  "unsafe_package"
]);

type WrittenCheck = { state: "ok" } | { state: "unverified" | "corrupt"; detail: string };

/**
 * Re-open the written file. A file the admission gate refuses for size or
 * protection is unverified, not corrupt; once admitted, an extractor that cannot
 * read it (`failed`, or `unavailable` after admission) means the edit broke it.
 */
async function verifyWritten(file: string): Promise<WrittenCheck> {
  try {
    await assertDocumentSourceAdmissible(file);
  } catch (error) {
    const detail = unknownErrorMessage(error);
    return error instanceof DocumentSourceAdmissionError && UNVERIFIABLE_ADMISSION.has(error.code)
      ? { state: "unverified", detail }
      : { state: "corrupt", detail };
  }
  try {
    const check = await extractDocumentArtifact(file);
    return check.extractionOutcome === "failed" || check.extractionOutcome === "unavailable"
      ? { state: "corrupt", detail: check.error ?? "unreadable" }
      : { state: "ok" };
  } catch (error) {
    return { state: "corrupt", detail: unknownErrorMessage(error) };
  }
}

/** Write the edited bytes and re-open them; a result that does not open is undone. */
export async function writeCheckedEdit(
  target: { abs: string; outputAbs: string; original: Buffer },
  bytes: Buffer,
  beforeWrite: (target: string) => void
): Promise<{ error: string } | { state: "ok" } | { state: "unverified"; detail: string }> {
  const { abs, outputAbs, original } = target;
  beforeWrite(outputAbs);
  await writeFileAtomicAsync(outputAbs, bytes);
  const check = await verifyWritten(outputAbs);
  if (check.state === "corrupt") {
    if (outputAbs === abs) await writeFileAtomicAsync(abs, original);
    else await rm(outputAbs, { force: true });
    return {
      error: `The edited file did not open (${check.detail}); the original was kept. Report this edit as not applied.`
    };
  }
  if (check.state === "ok") return { state: "ok" };
  return { state: "unverified", detail: check.detail };
}
