/** Which units of a DocumentArtifact a `ref` anchor names. */

import { formatRefAnchor, parseRefAnchor, type RefAnchor } from "../../utils/document-ref.js";
import type { DocumentArtifact, DocumentUnit } from "./types.js";

/**
 * What a page number counts in this document: pages, else its slides or
 * sections — "page 7" of a deck is slide 7, whatever word named it.
 */
export function numberedUnitKind(artifact: DocumentArtifact): string {
  if (artifact.units.some((unit) => unit.kind === "page")) return "page";
  return (
    artifact.units.find((unit) => unit.kind === "slide" || unit.kind === "section")?.kind ?? "page"
  );
}

/** The units an anchor names (pages of a range, a slide, a section, a sheet range); all units without one. */
export function unitsForAnchor(
  artifact: DocumentArtifact,
  anchor: RefAnchor | null
): DocumentUnit[] {
  if (!anchor) return artifact.units;
  if (anchor.kind === "page") {
    const kind = numberedUnitKind(artifact);
    return artifact.units.filter(
      (unit) => unit.kind === kind && unit.index >= anchor.from && unit.index <= anchor.to
    );
  }
  const wanted = formatRefAnchor(anchor);
  return artifact.units.filter((unit) => unit.ref === wanted);
}

/** The transcript section that covers the moment (sections start at their ref time). */
export function transcriptSectionAt(
  artifact: DocumentArtifact,
  seconds: number
): { unit: DocumentUnit; start: number } | undefined {
  const timed = artifact.units
    .map((unit) => ({
      unit,
      start:
        parseRefAnchor(unit.ref ?? "")?.kind === "time"
          ? (parseRefAnchor(unit.ref!) as { seconds: number }).seconds
          : null
    }))
    .filter((entry): entry is { unit: DocumentUnit; start: number } => entry.start !== null);
  return timed.filter((entry) => entry.start <= seconds).pop() ?? timed[0];
}
