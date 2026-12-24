/**
 * Export (PNG, PDF with one frame per page, editable HTML, JSON) and import
 * (board JSON or a whiteboard HTML file). Files go through the host: Mokun
 * saves them next to the board, a standalone page downloads them.
 */

import {
  buildWhiteboardDocument,
  readWhiteboardDocument,
  WHITEBOARD_EDITOR_ID
} from "../whiteboard/whiteboard-document.js";
import { boardIsEmpty } from "../whiteboard/whiteboard-owners.js";
import { whiteboardFieldCuts } from "../whiteboard/whiteboard-field-cuts.js";
import { normalizeWhiteboardSpec } from "../whiteboard/whiteboard-spec.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { EditorContext } from "./context.js";
import { uid } from "./dom.js";
import { buildPdf, base64ToBytes, bytesToBase64, type PdfPage } from "./pdf.js";
import { renderRegion, type PagePicture } from "./raster.js";
import { unicodeSlug } from "../utils/text-segmentation.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export type ExportFormat = "png" | "png-frame" | "pdf" | "html" | "json";

function dataUrlPayload(dataUrl: string): string {
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

/** The editor's own source, when this page carries it inline. */
export function inlineBundle(): string | undefined {
  const node = document.getElementById(WHITEBOARD_EDITOR_ID);
  return node?.textContent ?? undefined;
}

export class Exporter {
  constructor(private readonly context: EditorContext) {}

  private selectedFrameId(): string | undefined {
    const state = this.context.store.state;
    const id = state.selection[0];
    if (id && state.spec.frames.some((frame) => frame.id === id)) return id;
    return state.spec.frames.find((frame) =>
      frame.elements.some((element) => state.selection.includes(element.id))
    )?.id;
  }

  async export(format: ExportFormat): Promise<void> {
    const store = this.context.store;
    const spec = store.state.spec;
    const host = this.context.host;
    const name = unicodeSlug(spec.title, "whiteboard");
    try {
      let result: { ok: boolean; message?: string };
      if (format === "png" || format === "png-frame" || format === "pdf")
        await this.context.pages.load(spec);
      if (format === "png" || format === "png-frame") {
        const frameId = format === "png-frame" ? this.selectedFrameId() : undefined;
        const canvas = await renderRegion(spec, {
          ...(frameId ? { frameId } : {}),
          ...this.pictures()
        });
        const frameName = frameId
          ? spec.frames.find((frame) => frame.id === frameId)?.name
          : undefined;
        result = await host.exportFile({
          name: `${name}${frameName ? `-${unicodeSlug(frameName, "frame")}` : ""}.png`,
          mime: "image/png",
          data: dataUrlPayload(canvas.toDataURL("image/png")),
          encoding: "base64"
        });
      } else if (format === "pdf") {
        result = await host.exportFile({
          name: `${name}.pdf`,
          mime: "application/pdf",
          data: bytesToBase64(await this.pdf(spec)),
          encoding: "base64"
        });
      } else if (format === "json") {
        result = await host.exportFile({
          name: `${name}.board.json`,
          mime: "application/json",
          data: JSON.stringify(spec, null, 2),
          encoding: "utf8"
        });
      } else {
        const bundle = inlineBundle();
        if (bundle) {
          // A copy is a new board: its own id, so its browser autosave never mixes with the original's.
          const html = buildWhiteboardDocument(spec, { boardId: uid("board"), bundle });
          result = await host.exportFile({
            name: `${name}.html`,
            mime: "text/html",
            data: html,
            encoding: "utf8"
          });
        } else if (host.exportEditableHtml) {
          result = await host.exportEditableHtml(spec);
        } else {
          result = { ok: false, message: "This host cannot build an editable HTML file" };
        }
      }
      store.toast(result.message ?? (result.ok ? "Exported" : "Export failed"));
    } catch (error) {
      store.toast(`Export failed: ${unknownErrorMessage(error)}`);
    }
  }

  /** Where the board's design-page pictures are (an export draws them as the board shows them). */
  private pictures(): { pagePicture: PagePicture } {
    return { pagePicture: (page, device) => this.context.pages.urlOf(page, device) };
  }

  /** One page per visible frame; the whole board first when there are free items (or no frames). */
  private async pdf(spec: WhiteboardSpec): Promise<Uint8Array> {
    const frames = spec.frames.filter((frame) => !frame.hidden);
    const pages: PdfPage[] = [];
    const wholeBoard = frames.length === 0 || (spec.elements ?? []).length > 0;
    for (const frame of wholeBoard ? [undefined, ...frames] : frames) {
      const canvas = await renderRegion(spec, {
        ...(frame ? { frameId: frame.id } : {}),
        scale: 2,
        ...this.pictures()
      });
      const jpeg = base64ToBytes(dataUrlPayload(canvas.toDataURL("image/jpeg", 0.92)));
      // 96 css px per inch → 72 pt per inch; the canvas is at 2x.
      pages.push({
        jpeg,
        width: canvas.width,
        height: canvas.height,
        pageWidth: (canvas.width / 2) * 0.75,
        pageHeight: (canvas.height / 2) * 0.75
      });
    }
    return buildPdf(pages, spec.title);
  }

  /** Import a board JSON or a whiteboard HTML file (replaces the board, undoable). */
  async import(file: File): Promise<void> {
    const store = this.context.store;
    if (store.state.readOnly) return;
    const text = await file.text();
    let spec: WhiteboardSpec | undefined;
    // Fields of the file that the board holds only in part.
    let cuts = 0;
    if (/\.html?$/i.test(file.name) || text.trimStart().startsWith("<")) {
      spec = readWhiteboardDocument(text)?.spec;
    } else {
      try {
        const parsed: unknown = JSON.parse(text);
        const raw = parsed && typeof parsed === "object" && "spec" in parsed ? parsed.spec : parsed;
        spec = normalizeWhiteboardSpec(raw).spec;
        cuts = whiteboardFieldCuts(raw).length;
      } catch {
        spec = undefined;
      }
    }
    if (!spec || boardIsEmpty(spec)) {
      store.toast("That file does not contain a whiteboard");
      return;
    }
    if (
      !boardIsEmpty(store.state.spec) &&
      !window.confirm(`Replace this board with “${spec.title}”? You can undo it.`)
    )
      return;
    store.commit(spec, { selection: [] });
    store.toast(`Imported “${spec.title}”${cuts > 0 ? ` · ✂ ${cuts}` : ""}`);
  }
}
