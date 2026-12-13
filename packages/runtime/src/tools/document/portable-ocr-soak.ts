/**
 * Standing soak for the portable OCR tier. On a Mac the helper's Vision read is the reference; with
 * `MOKUN_PORTABLE_OCR_SOAK=log` the same pages are also read by PP-OCRv5 in
 * the background and pages whose words diverge are appended to the shared
 * soak log (`evidence-diff.log` in the state dir of the Mokun config folder, diff-recorder) — never
 * into the user's folder. Real documents thus
 * keep measuring the tier that Linux/Windows rely on. Off by default; never
 * blocks or fails a read.
 */

import { appendEvidenceDiffLine } from "../../agent/evidence/diff-recorder.js";
import { mokunConfigDir } from "./config-dir.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

/**
 * Word overlap below this logs a divergence. Measured 2026-10-01 (Vision vs PP-OCRv5, 200 dpi): 1.00 on the corpus scan page and the two-column report page.
 * @provenance measured
 */
export const PORTABLE_OCR_AGREEMENT_FLOOR = 0.85;

/** Mokun's own config dir — the soak log never lands in the folder being read. */
export function soakLogRoot(): string {
  return mokunConfigDir();
}

export function portableOcrSoakEnabled(): boolean {
  return process.env.MOKUN_PORTABLE_OCR_SOAK === "log";
}

function words(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize("NFKC")
      .match(/[\p{L}\p{N}][\p{L}\p{N}.,%€$-]*/gu) ?? []
  );
}

/** Share of the reference's words the candidate also has (multiset overlap, 0–1). */
export function wordAgreement(reference: string, candidate: string): number {
  const want = words(reference);
  if (want.length === 0) return 1;
  const have = new Map<string, number>();
  for (const word of words(candidate)) have.set(word, (have.get(word) ?? 0) + 1);
  let hit = 0;
  for (const word of want) {
    const left = have.get(word) ?? 0;
    if (left > 0) {
      hit += 1;
      have.set(word, left - 1);
    }
  }
  return hit / want.length;
}

/** Compare the portable read of each page with the reference read; log divergences. */
export async function soakPortableOcr(
  logRoot: string,
  filePath: string,
  reference: ReadonlyArray<{ page: number; text: string }>,
  readPortable: (
    pages: number[]
  ) => Promise<ReadonlyArray<{ page: number; text: string; engine: string }>>
): Promise<void> {
  const pages = reference.filter((page) => words(page.text).length >= 5).map((page) => page.page);
  if (!pages.length) return;
  try {
    const portable = new Map((await readPortable(pages)).map((page) => [page.page, page]));
    for (const page of reference) {
      const other = portable.get(page.page);
      if (!other || !pages.includes(page.page)) continue;
      const agreement = wordAgreement(page.text, other.text);
      if (agreement < PORTABLE_OCR_AGREEMENT_FLOOR) {
        await appendEvidenceDiffLine(
          logRoot,
          `[portable-ocr] ${filePath} p.${page.page}: ${other.engine} agrees on ${(agreement * 100).toFixed(0)} % of the reference words`
        );
      }
    }
  } catch (error) {
    await appendEvidenceDiffLine(
      logRoot,
      `[portable-ocr] ${filePath}: portable read failed (${unknownErrorMessage(error)})`
    );
  }
}
