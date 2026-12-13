/**
 * Diagram export: the SVG as a standalone file, or a 2x PNG rasterized through
 * a canvas on the block's background (a transparent PNG loses its ink on a
 * dark viewer). Saving goes through the app's one save helper.
 */

import {
  saveBlobFile,
  saveTextFile,
  type SaveOutcome
} from "../../../infrastructure/export/download-file.js";
import type { RenderedDiagram } from "./diagram-renderer.js";
import { standaloneSvg } from "./diagram-svg.js";

const PNG_SCALE = 2;
/** Browsers refuse canvases past roughly this side length. @provenance external */
const MAX_CANVAS_SIDE = 16384;
const SVG_MIME = "image/svg+xml";

/** The 2x pixel size, reduced to stay inside the canvas limit. */
export function pngPixelSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(PNG_SCALE, MAX_CANVAS_SIDE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

async function rasterize(diagram: RenderedDiagram, background: string): Promise<Blob> {
  const markup = standaloneSvg(diagram.svg, diagram.size);
  const url = URL.createObjectURL(new Blob([markup], { type: `${SVG_MIME};charset=utf-8` }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const pixels = pngPixelSize(diagram.size.width, diagram.size.height);
    const canvas = document.createElement("canvas");
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas unavailable");
    context.fillStyle = background;
    context.fillRect(0, 0, pixels.width, pixels.height);
    context.drawImage(image, 0, 0, pixels.width, pixels.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("png encode failed"))),
        "image/png"
      )
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function exportDiagramSvg(diagram: RenderedDiagram): Promise<SaveOutcome> {
  return saveTextFile({
    filename: "diagram.svg",
    content: standaloneSvg(diagram.svg, diagram.size),
    mimeType: SVG_MIME
  });
}

export async function exportDiagramPng(
  diagram: RenderedDiagram,
  background: string
): Promise<SaveOutcome> {
  return saveBlobFile("diagram.png", await rasterize(diagram, background));
}
