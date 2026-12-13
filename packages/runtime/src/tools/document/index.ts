/**
 * Document plane public surface.
 */

export type {
  DocumentArtifact,
  DocumentDisclosure,
  DocumentKind,
  DocumentUnit,
  DocumentUnitKind
} from "./types.js";

export {
  DOCUMENT_DISCLOSURE_PREVIEW_UNITS,
  buildDocumentOutline,
  discloseDocumentArtifact,
  formatDocumentUnit,
  joinDocumentUnits,
  resolveDisclosureBudgets
} from "./disclosure.js";

export { extractDocumentArtifact } from "./extract-artifact.js";
export { listZipArchive, readZipArchiveTextEntry } from "./archive-read.js";

export {
  DOCUMENT_VISION_LONG_EDGE,
  DOCUMENT_VISION_MAX_IMAGES,
  renderDocumentVisionPages
} from "./page-render.js";

export { attachDocumentVisionPreviews } from "./vision-preview.js";
