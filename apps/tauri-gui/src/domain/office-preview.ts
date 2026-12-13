/**
 * Paged Office previews: the runtime renders Word / Excel /
 * PowerPoint through its one renderer chain and returns the first pages as PNG
 * (`renderDocumentPreview` with `images`). No client-side rendering, no
 * Rust bridge — the images arrive with the IPC result.
 */

import type { ArtifactKind } from "./artifact-kind.js";
import { uiText } from "../i18n/ui-text.js";

export type OfficePreviewView =
  | { kind: "pages"; pages: number; engine: string; images: Array<{ page: number; src: string }> }
  | { kind: "error"; message: string };

const OFFICE_KINDS: ReadonlySet<ArtifactKind> = new Set([
  "document",
  "spreadsheet",
  "presentation"
]);

export function isOfficePreviewKind(kind: ArtifactKind): boolean {
  return OFFICE_KINDS.has(kind);
}

const ENGINE_LABEL: Record<string, string> = {
  // A PDF pages as it is — no renderer worth naming.
  pdf: "",
  quicklook: "Quick Look",
  libreoffice: "LibreOffice",
  twin: uiText("app.domain.office.twin")
};

/** "3 pages · LibreOffice" */
export function officePreviewCaption(view: Extract<OfficePreviewView, { kind: "pages" }>): string {
  const engine = ENGINE_LABEL[view.engine] ?? view.engine;
  return [uiText("app.domain.office.pages", { count: view.pages }), engine]
    .filter(Boolean)
    .join(" · ");
}

export function readOfficePreview(value: unknown): OfficePreviewView {
  if (!value || typeof value !== "object")
    return { kind: "error", message: uiText("app.domain.office.noPreview") };
  const record = value as Record<string, unknown>;
  if (record.success !== true) {
    return {
      kind: "error",
      message:
        typeof record.error === "string" ? record.error : uiText("app.domain.office.noPreviewHere")
    };
  }
  const images = Array.isArray(record.images)
    ? record.images.flatMap((entry) => {
        const image = entry as { page?: unknown; pngBase64?: unknown };
        return typeof image.page === "number" && typeof image.pngBase64 === "string"
          ? [{ page: image.page, src: `data:image/png;base64,${image.pngBase64}` }]
          : [];
      })
    : [];
  return {
    kind: "pages",
    pages: typeof record.pages === "number" ? record.pages : images.length,
    engine: typeof record.engine === "string" ? record.engine : "",
    images
  };
}
