/**
 * The one pdfjs-dist loader for Node. pdfjs needs a worker module even in its
 * "fake worker" (same-thread) mode: with `workerSrc = ""` every getDocument
 * failed.
 * The legacy build is the Node-supported one; eval is disabled (font
 * programs never compile to JS) and standard fonts load from the package.
 */

import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface PdfjsDocument {
  numPages: number;
  getPage(pageNumber: number): Promise<{
    getTextContent(): Promise<{
      items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }>;
    }>;
    getViewport(options: { scale: number }): { width: number; height: number };
  }>;
  /** AcroForm fields by name (null without a form). */
  getFieldObjects(): Promise<Record<string, PdfjsFieldObject[]> | null>;
  /** An XFA-only form: its fields are not AcroForm fields. */
  isPureXfa?: boolean;
  destroy(): Promise<void>;
}

export interface PdfjsFieldObject {
  type?: string;
  value?: unknown;
  exportValues?: unknown;
  editable?: boolean;
  /** Choice fields: the options. */
  items?: Array<{ exportValue?: unknown; displayValue?: unknown }>;
  /** 0-based page index. */
  page?: number;
}

interface PdfjsModule {
  GlobalWorkerOptions: { workerSrc: string };
  getDocument(input: Record<string, unknown>): { promise: Promise<PdfjsDocument> };
}

let loaded: Promise<{ lib: PdfjsModule; standardFontDataUrl: string }> | null = null;

async function load(): Promise<{ lib: PdfjsModule; standardFontDataUrl: string }> {
  const require = createRequire(import.meta.url);
  const lib = (await import(
    pathToFileURL(require.resolve("pdfjs-dist/legacy/build/pdf.mjs")).href
  )) as PdfjsModule;
  lib.GlobalWorkerOptions.workerSrc = pathToFileURL(
    require.resolve("pdfjs-dist/legacy/build/pdf.worker.mjs")
  ).href;
  const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
  return { lib, standardFontDataUrl: `${path.join(root, "standard_fonts")}${path.sep}` };
}

/** Open a PDF from bytes. Caller destroys the document when done. */
export async function openPdfDocument(data: Uint8Array): Promise<PdfjsDocument> {
  loaded ??= load();
  const { lib, standardFontDataUrl } = await loaded;
  return lib.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    standardFontDataUrl,
    verbosity: 0
  }).promise;
}
