/**
 * PDF ops of `edit_document`: page
 * operations, stamps, metadata, forms, password removal and secure redaction,
 * applied by the macOS helper (PDFKit). This module turns the model's ops into
 * helper ops: aliases, merge refs resolved through the read grants, output
 * paths for split / extract (next to the file, never overwriting), pages from
 * refs (`Bericht.pdf#p=2-4`).
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { openPdfDocument } from "../document/pdfjs-loader.js";
import { parseDocumentRef } from "../../utils/document-ref.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

type Raw = Record<string, unknown>;

const PDF_OP_ALIASES: Record<string, string> = {
  append: "merge",
  combine: "merge",
  extract: "extract_pages",
  delete: "delete_pages",
  remove_pages: "delete_pages",
  order: "reorder",
  page_numbers: "stamp_page_numbers",
  number_pages: "stamp_page_numbers",
  metadata: "set_metadata",
  fill: "fill_form",
  fill_placeholders: "fill_form",
  decrypt: "decrypt_with_password",
  unlock: "decrypt_with_password",
  remove_password: "decrypt_with_password",
  black_out: "redact",
  signature: "sign",
  stamp_signature: "sign"
};

export const PDF_OPS = [
  "merge",
  "split",
  "extract_pages",
  "reorder",
  "rotate",
  "delete_pages",
  "watermark",
  "stamp_page_numbers",
  "set_metadata",
  "fill_form",
  "flatten",
  "decrypt_with_password",
  "redact",
  "sign"
] as const;

export function pdfOpName(op: Raw): string {
  const name = asScalarString(op.op ?? op.type ?? op.action)
    .trim()
    .toLowerCase()
    .replace(/[\s-]/g, "_");
  return PDF_OP_ALIASES[name] ?? name;
}

/** "2-4" / [2,3,4] / "p=2-4" → the helper's page list (strings pass through as ranges). */
function pages(value: unknown): unknown {
  if (typeof value === "string") return value.replace(/^#?p=/, "");
  return value;
}

/** A path next to `abs` that does not exist yet: "<stem> (<label>).pdf", then " 2", " 3"… */
export function siblingPath(abs: string, label: string, taken: Set<string>): string {
  const dir = path.dirname(abs);
  const stem = path.basename(abs, path.extname(abs));
  for (let n = 1; n < 200; n++) {
    const candidate = path.join(dir, `${stem} (${label}${n > 1 ? ` ${n}` : ""}).pdf`);
    if (!existsSync(candidate) && !taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
  throw new Error(`no free file name for ${stem} (${label})`);
}

/** Pages pdf.js can open (rejects when the file is damaged). */
export async function pdfPageCount(abs: string): Promise<number> {
  const doc = await openPdfDocument(new Uint8Array(await readFile(abs)));
  try {
    return doc.numPages;
  } finally {
    await doc.destroy();
  }
}

/** True when the PDF carries a digital signature field (an edit invalidates the signature). */
export async function pdfHasSignature(abs: string): Promise<boolean> {
  const doc = await openPdfDocument(new Uint8Array(await readFile(abs)));
  try {
    const fields = await doc.getFieldObjects().catch((error: unknown) => {
      noteSuppressedError("pdf-ops.pdfHasSignature", error, "probe");
      return null;
    });
    return Object.values(fields ?? {}).some((widgets) =>
      widgets.some((w) => w.type === "signature")
    );
  } finally {
    await doc.destroy();
  }
}

export interface PdfPlan {
  ops: Raw[];
  /** The model's op index behind each planned op (merge expands to one op per input). */
  sources: number[];
  /** New files the helper will write (checkpoint before writing). */
  outputs: string[];
  failed: Array<{ index: number; op: string; reason: string }>;
}

/** Where the helper ops of one model op, and its refusals, are collected. */
interface PlanSink {
  emit: (next: Raw) => void;
  fail: (reason: string) => void;
}

function planMerge(
  op: Raw,
  resolveInput: (ref: string) => string | null,
  { emit, fail }: PlanSink
): void {
  const refs = Array.isArray(op.inputs)
    ? op.inputs
    : Array.isArray(op.files)
      ? op.files
      : (op.input ?? op.file)
        ? [op.input ?? op.file]
        : [];
  if (refs.length === 0) {
    fail('merge needs inputs: ["Appendix.pdf", "Scan.pdf#p=2-3"]');
    return;
  }
  for (const ref of refs.map(String)) {
    const parsed = parseDocumentRef(ref);
    const input = resolveInput(parsed.file);
    if (!input) {
      fail(`merge input not found or not readable: ${ref}`);
      continue;
    }
    emit({
      op: "merge",
      paths: [input],
      ...(parsed.anchor?.kind === "page"
        ? { pages: `${parsed.anchor.from}-${parsed.anchor.to}` }
        : {})
    });
  }
}

async function planSplit(
  abs: string,
  op: Raw,
  targets: { taken: Set<string>; outputs: string[] },
  { emit, fail }: PlanSink
): Promise<void> {
  let groups: string[] = [];
  if (Array.isArray(op.ranges)) {
    groups = op.ranges.map((r) => String(pages(r)));
  } else {
    const every = Number(op.every ?? op.size ?? 1);
    const total = await pdfPageCount(abs).catch((error: unknown) => {
      noteSuppressedError("pdf-ops.planPdfOps", error, "probe");
      return 0;
    });
    if (!total || !(every >= 1)) {
      fail(
        total
          ? "split needs every (pages per part) or ranges"
          : "could not count the pages (password-protected? remove the password first)"
      );
      return;
    }
    for (let start = 1; start <= total; start += every)
      groups.push(`${start}-${Math.min(total, start + every - 1)}`);
  }
  const parts = groups.map((range, i) => {
    const out = siblingPath(abs, `part ${i + 1}`, targets.taken);
    targets.outputs.push(out);
    return { pages: range, out };
  });
  emit({ op: "split", parts });
}

function planStamp(
  name: string,
  op: Raw,
  resolveInput: (ref: string) => string | null,
  { emit, fail }: PlanSink
): void {
  // An image comes by ref through the read grants (PNG / JPEG), never as a page-chosen path.
  const ref = typeof op.image === "string" ? op.image : "";
  const imagePath = ref ? resolveInput(parseDocumentRef(ref).file) : null;
  if (ref && (!imagePath || !/\.(?:png|jpe?g)$/i.test(imagePath))) {
    fail(`${name}: image not found or not a PNG/JPEG: ${ref}`);
    return;
  }
  const { image: _image, ...rest } = op;
  emit({
    ...rest,
    op: name,
    ...(imagePath ? { imagePath } : {}),
    ...(op.pages !== undefined ? { pages: pages(op.pages) } : {})
  });
}

/** Translate model ops into helper ops. `resolveInput` maps a ref to a readable absolute path (grants). */
export async function planPdfOps(
  abs: string,
  rawOps: Raw[],
  resolveInput: (ref: string) => string | null
): Promise<PdfPlan> {
  const planned: Raw[] = [];
  const sources: number[] = [];
  const outputs: string[] = [];
  const failed: PdfPlan["failed"] = [];
  const taken = new Set<string>();
  for (const [index, op] of rawOps.entries()) {
    const name = pdfOpName(op);
    const emit = (next: Raw) => {
      planned.push(next);
      sources.push(index);
    };
    const fail = (reason: string) => failed.push({ index, op: name || "(missing op)", reason });
    const sink: PlanSink = { emit, fail };
    if (!(PDF_OPS as readonly string[]).includes(name)) {
      fail(`"${name}" is not a PDF op — use ${PDF_OPS.join(", ")}`);
      continue;
    }
    switch (name) {
      case "merge":
        planMerge(op, resolveInput, sink);
        break;
      case "extract_pages": {
        const out = siblingPath(
          abs,
          `pages ${String(pages(op.pages ?? "")).replace(/,\s*/g, "+")}`,
          taken
        );
        outputs.push(out);
        emit({ op: "extract_pages", pages: pages(op.pages), out });
        break;
      }
      case "split":
        await planSplit(abs, op, { taken, outputs }, sink);
        break;
      case "watermark":
      case "sign":
        planStamp(name, op, resolveInput, sink);
        break;
      case "delete_pages":
      case "rotate":
        emit({ ...op, op: name, ...(op.pages !== undefined ? { pages: pages(op.pages) } : {}) });
        break;
      case "reorder":
        emit({ op: name, order: op.order ?? op.pages });
        break;
      case "fill_form":
        emit({ op: name, values: op.values ?? op.fields ?? op.data ?? {} });
        break;
      default:
        emit({ ...op, op: name });
    }
  }
  return { ops: planned, sources, outputs, failed };
}

export type PdfEngine = "helper" | "pdf-lib";

/**
 * The one PDF executor: the macOS helper (PDFKit) when it offers `pdf-edit`,
 * the portable pdf-lib engine everywhere else — same op contract, same tests.
 */
export async function runPdfOps(
  abs: string,
  out: string,
  ops: Raw[],
  engine?: PdfEngine
): Promise<import("../document/platform-services.js").PdfEditResult & { engine: PdfEngine }> {
  const services = await import("../document/platform-services.js");
  const chosen: PdfEngine =
    engine ??
    ((await services.getPlatformCapabilities())["pdf-edit"].available ? "helper" : "pdf-lib");
  if (chosen === "helper") return { ...(await services.editPdf(abs, out, ops)), engine: chosen };
  const { pdfLibEdit } = await import("./pdf-lib-engine.js");
  return { ...(await pdfLibEdit(abs, out, ops)), engine: chosen };
}
