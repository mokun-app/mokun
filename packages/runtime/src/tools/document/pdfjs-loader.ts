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
  getDocument(input: Record<string, unknown>): {
    promise: Promise<
      Omit<PdfjsDocument, "destroy" | "getFieldObjects"> & { getFieldObjects(): Promise<unknown> }
    >;
    destroy(): Promise<void>;
  };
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
  const task = lib.getDocument({
    data,
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    standardFontDataUrl,
    verbosity: 0
  });
  const doc = await task.promise;
  const rawFieldObjects = doc.getFieldObjects.bind(doc);
  return Object.assign(doc, {
    // The document proxy has no destroy of its own: the loading task owns the worker and the data.
    destroy: () => task.destroy(),
    getFieldObjects: async () => fieldObjectsRecord(await rawFieldObjects())
  });
}

/** pdf.js hands the fields over as a Map (a plain object in older releases); callers get a record. */
function fieldObjectsRecord(raw: unknown): Record<string, PdfjsFieldObject[]> | null {
  if (raw instanceof Map) {
    const fields = raw as Map<string, PdfjsFieldObject[]>;
    return fields.size > 0 ? Object.fromEntries(fields) : null;
  }
  return raw && typeof raw === "object" ? (raw as Record<string, PdfjsFieldObject[]>) : null;
}
