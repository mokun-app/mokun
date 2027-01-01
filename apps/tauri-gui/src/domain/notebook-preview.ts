/** A Jupyter notebook as the runtime reads it (`readNotebookPreview`) — Swift `NotebookBlock`. */

import { uiText } from "../i18n/ui-text.js";

export type NotebookBlock =
  { kind: "markdown" | "output" | "error"; text: string } | { kind: "image"; src: string };

export type NotebookPreviewView =
  { kind: "blocks"; blocks: NotebookBlock[] } | { kind: "error"; message: string };

const TEXT_KINDS = ["markdown", "output", "error"] as const;
/** What an `<img>` may be given; an SVG or a page is not among them. */
const IMAGE_TYPE = /^image\/(?:png|jpeg|gif|webp)$/u;

/** A block of a kind this app does not know is left out. */
function blockOf(raw: unknown): NotebookBlock[] {
  if (!raw || typeof raw !== "object") return [];
  const { kind, text, mimeType, base64 } = raw as Record<string, unknown>;
  const textKind = TEXT_KINDS.find((known) => known === kind);
  if (textKind && typeof text === "string") return [{ kind: textKind, text }];
  return kind === "image" &&
    typeof base64 === "string" &&
    typeof mimeType === "string" &&
    IMAGE_TYPE.test(mimeType)
    ? [{ kind, src: `data:${mimeType};base64,${base64}` }]
    : [];
}

export function readNotebookPreviewResult(value: unknown): NotebookPreviewView {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return record.success === true && Array.isArray(record.blocks)
    ? { kind: "blocks", blocks: record.blocks.flatMap(blockOf) }
    : {
        kind: "error",
        message:
          typeof record.error === "string" ? record.error : uiText("app.domain.notebook.unreadable")
      };
}
