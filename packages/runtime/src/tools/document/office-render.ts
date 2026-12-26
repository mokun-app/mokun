/**
 * The one Office → paged PDF renderer chain. Every visual use — vision QA pages, client previews — goes
 * PDF → `page-render.ts`, so there is one place that knows how a Word, Excel
 * or PowerPoint file looks:
 *
 *   1. macOS Quick Look (`qlmanage -p` → the Office generator's HTML → Chromium
 *      print), which renders every slide / sheet / page of any file — OOXML
 *      decks one slide per run (`quicklook-deck.ts`),
 *   2. an installed LibreOffice (headless `soffice --convert-to pdf`),
 *   3. the HTML twin of a Mokun-created .docx (its spec sidecar, only while the
 *      file is unchanged since).
 *
 * The file's own bytes come first: the twin shows
 * the spec, so a renderer of the real file is the truer picture whenever one
 * exists; the twin covers Linux/Windows without LibreOffice.
 *
 * MS Office / Keynote exports are not used: they need an Automation prompt,
 * which a background render must never raise. Results are cached by content
 * hash. When nothing can render, the caller gets the engines tried and says so.
 */

import { createHash } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { toolExecOptions } from "../../utils/bundled-tools.js";
import { currentToolCallSignal } from "../../utils/tool-call-context.js";
import { officePackSoffice } from "./office-pack.js";
import { engineDeadline, runHelper } from "./office-render-process.js";
import type { FileKind } from "./quicklook-print-html.js";
import { quickLookAvailable, renderWithQuickLook } from "./quicklook-render.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

export type OfficeRenderEngine = "twin" | "quicklook" | "libreoffice";

/** Formats the chain can page (iWork stays with its own export path). */
export const OFFICE_RENDER_EXTENSIONS = new Set([
  "docx",
  "docm",
  "doc",
  "rtf",
  "odt",
  "pptx",
  "pptm",
  "ppt",
  "odp",
  "xlsx",
  "xlsm",
  "xls",
  "ods"
]);

/**
 * Prior of the learned render deadline (`engineDeadline`) of one LibreOffice conversion.
 * @provenance prior
 */
const LIBREOFFICE_TIMEOUT_MS = 180_000;
/** Bumped when a renderer's output changes, so cached PDFs re-render. */
const RENDER_VERSION = 3; // @provenance contract

export type OfficeRenderResult =
  | { ok: true; pdfPath: string; engine: OfficeRenderEngine; cached: boolean }
  | { ok: false; tried: string[] };

export interface OfficeRenderOptions {
  cacheDir: string;
  /** Content hash of the file when the caller already has it. */
  sourceHash?: string;
  /** Builds the HTML-twin PDF for a Mokun-created file (null = no fresh twin). */
  twin?: () => Promise<Buffer | null>;
  /** Restrict the chain (tests, or a caller that needs one engine). */
  engines?: readonly OfficeRenderEngine[];
}

function fileKind(ext: string): FileKind {
  if (["pptx", "pptm", "ppt", "odp"].includes(ext)) return "presentation";
  if (["xlsx", "xlsm", "xls", "ods"].includes(ext)) return "spreadsheet";
  return "document";
}

/** An installed LibreOffice: `MOKUN_LIBREOFFICE`, Mokun's Office rendering pack, `soffice` / `libreoffice` on PATH, the macOS app. */
export function findLibreOffice(): string | null {
  const override = process.env.MOKUN_LIBREOFFICE?.trim();
  if (override) return existsSync(override) ? override : null;
  const pack = officePackSoffice();
  if (pack) return pack;
  const pathDirs = (toolExecOptions().env.PATH ?? process.env.PATH ?? "")
    .split(path.delimiter)
    .filter(Boolean);
  const exe = process.platform === "win32" ? [".exe", ".com"] : [""];
  for (const dir of pathDirs) {
    for (const name of ["soffice", "libreoffice"]) {
      for (const suffix of exe) {
        const candidate = path.join(dir, `${name}${suffix}`);
        if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
      }
    }
  }
  const fixed =
    process.platform === "darwin"
      ? ["/Applications/LibreOffice.app/Contents/MacOS/soffice"]
      : process.platform === "win32"
        ? ["C:\\Program Files\\LibreOffice\\program\\soffice.exe"]
        : ["/usr/lib/libreoffice/program/soffice", "/opt/libreoffice/program/soffice"];
  return fixed.find((candidate) => existsSync(candidate)) ?? null;
}

async function hashFile(filePath: string): Promise<string> {
  return createHash("sha256")
    .update(await readFile(filePath))
    .digest("hex");
}

async function renderWithLibreOffice(
  binary: string,
  filePath: string,
  signal: AbortSignal | undefined
): Promise<Buffer | null> {
  const out = await mkdtemp(path.join(tmpdir(), "mokun-lo-render-"));
  try {
    // A private profile: a running LibreOffice instance must not swallow the conversion.
    const profile = `file://${path.join(out, "profile").split(path.sep).join("/")}`;
    await runHelper(
      binary,
      [
        `-env:UserInstallation=${profile}`,
        "--headless",
        "--convert-to",
        "pdf",
        "--outdir",
        out,
        filePath
      ],
      engineDeadline("libreoffice", LIBREOFFICE_TIMEOUT_MS),
      signal,
      16 * 1024 * 1024
    );
    const pdf = path.join(out, `${path.basename(filePath, path.extname(filePath))}.pdf`);
    return existsSync(pdf) ? await readFile(pdf) : null;
  } catch (error) {
    console.warn(
      `[office-render] LibreOffice failed for ${path.basename(filePath)}: ${unknownErrorMessage(error)}`
    );
    return null;
  } finally {
    await rm(out, { recursive: true, force: true }).catch((error: unknown) => {
      noteSuppressedError("office-render.renderWithLibreOffice", error, "best-effort");
      return undefined;
    });
  }
}

/** Render an Office file to a paged PDF through the chain; cached by content hash. */
export async function renderOfficeToPdf(
  filePath: string,
  options: OfficeRenderOptions
): Promise<OfficeRenderResult> {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  if (!OFFICE_RENDER_EXTENSIONS.has(ext))
    return { ok: false, tried: [`.${ext} is not an Office format`] };
  const hash = options.sourceHash ?? (await hashFile(filePath));
  await mkdir(options.cacheDir, { recursive: true });
  const cacheBase = path.join(options.cacheDir, `${hash.slice(0, 24)}-v${RENDER_VERSION}`);
  const allowed = (engine: OfficeRenderEngine) =>
    !options.engines || options.engines.includes(engine);
  for (const engine of ["quicklook", "libreoffice", "twin"] as const) {
    if (!allowed(engine)) continue;
    const cached = `${cacheBase}-${engine}.pdf`;
    if (existsSync(cached)) return { ok: true, pdfPath: cached, engine, cached: true };
  }
  // A cancelled tool call stops the running helper and the rest of the chain.
  const signal = currentToolCallSignal();
  const tried: string[] = [];
  const attempts: Array<[OfficeRenderEngine, () => Promise<Buffer | null>]> = [];
  const quickLook = allowed("quicklook") && quickLookAvailable();
  if (quickLook)
    attempts.push(["quicklook", () => renderWithQuickLook(filePath, fileKind(ext), signal)]);
  const libreOffice = allowed("libreoffice") ? findLibreOffice() : null;
  if (libreOffice)
    attempts.push(["libreoffice", () => renderWithLibreOffice(libreOffice, filePath, signal)]);
  if (options.twin && allowed("twin")) attempts.push(["twin", options.twin]);
  for (const [engine, render] of attempts) {
    if (signal?.aborted) break;
    const pdf = await render().catch((error: unknown) => {
      noteSuppressedError("office-render.renderOfficeToPdf", error, "probe");
      return null;
    });
    if (pdf && pdf.subarray(0, 5).toString("latin1") === "%PDF-") {
      const target = `${cacheBase}-${engine}.pdf`;
      await writeFile(target, pdf);
      return { ok: true, pdfPath: target, engine, cached: false };
    }
    tried.push(
      engine === "twin"
        ? "Mokun's own layout (no fresh spec)"
        : engine === "quicklook"
          ? "Quick Look"
          : "LibreOffice"
    );
  }
  if (allowed("quicklook") && !quickLook) tried.push("Quick Look (macOS only)");
  if (allowed("libreoffice") && !libreOffice) tried.push("LibreOffice (not installed)");
  return { ok: false, tried };
}
