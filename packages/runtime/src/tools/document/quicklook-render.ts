/**
 * The Quick Look engine of the Office renderer chain: `qlmanage -p` previews
 * (decks one slide per run) printed to PDF. macOS only.
 */

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { LearnedDeadlineSpec } from "../../utils/learned-deadline.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";
import { docxWithTableWidths } from "../office-edit/docx-table-grid.js";
import { engineDeadline, runHelper } from "./office-render-process.js";
import {
  inlineAttachments,
  spreadsheetHtml,
  withPrintCss,
  type FileKind
} from "./quicklook-print-html.js";
import { joinSlidePreviews, openSlideSplitDeck } from "./quicklook-deck.js";

const QUICKLOOK_BINARY = "/usr/bin/qlmanage";
/**
 * Prior of the learned render deadline (`engineDeadline`) of one `qlmanage` run.
 * @provenance prior
 */
const QUICKLOOK_TIMEOUT_MS = 60_000;
/**
 * Cap on a whole deck render (one `qlmanage` run per slide, a few at a time): a runaway bound, each slide run learns its own deadline within it.
 * @provenance cap
 */
const QUICKLOOK_DECK_TIMEOUT_MS = 180_000;
const QUICKLOOK_DECK_CONCURRENCY = 4; // @provenance cap

let quickLookOverride: { binary: string; timeoutMs: number } | null = null;

/** Tests: a stand-in `qlmanage` and a short per-run timeout (null restores the real one). */
export function setQuickLookForTest(value: { binary: string; timeoutMs: number } | null): void {
  quickLookOverride = value;
}

function quickLookBinary(): string {
  return quickLookOverride?.binary ?? QUICKLOOK_BINARY;
}

/** `engine`: `quicklook` for a whole file, `quicklook-slide` for one slide of a deck (at most `remainingMs` left of its budget). */
function quickLookDeadline(
  engine: "quicklook" | "quicklook-slide",
  remainingMs = Infinity
): number | LearnedDeadlineSpec {
  return quickLookOverride
    ? Math.min(quickLookOverride.timeoutMs, remainingMs)
    : engineDeadline(engine, QUICKLOOK_TIMEOUT_MS, remainingMs);
}

export function quickLookAvailable(): boolean {
  return process.platform === "darwin" && existsSync(quickLookBinary());
}

/** One `qlmanage -p` run into `out`: the generated preview bundle, or null. */
async function quickLookBundle(
  filePath: string,
  out: string,
  timeout: number | LearnedDeadlineSpec,
  signal: AbortSignal | undefined
): Promise<{ dir: string; files: string[] } | null> {
  await runHelper(quickLookBinary(), ["-p", "-o", out, filePath], timeout, signal);
  const bundle = (await readdir(out)).find((name) => name.endsWith(".qlpreview"));
  if (!bundle) return null;
  const dir = path.join(out, bundle);
  return { dir, files: await readdir(dir) };
}

/**
 * A multi-slide OOXML deck, previewed one slide per `qlmanage` run (see
 * `quicklook-deck.ts` for why). Null when the file cannot be split, so the
 * caller previews the whole deck instead. The first failed slide stops its
 * siblings, and the call returns only once every run has exited.
 */
async function quickLookDeckHtml(
  filePath: string,
  out: string,
  outer: AbortSignal | undefined
): Promise<string | null> {
  const deck = await openSlideSplitDeck(filePath).catch((error: unknown) => {
    noteSuppressedError("quicklook-render.quickLookDeckHtml", error, "probe");
    return null;
  });
  if (!deck || deck.slideCount < 2) return null;
  const deadline = Date.now() + QUICKLOOK_DECK_TIMEOUT_MS;
  const previews = new Array<string>(deck.slideCount);
  const stopSiblings = new AbortController();
  const signal = outer ? AbortSignal.any([outer, stopSiblings.signal]) : stopSiblings.signal;
  let next = 0;
  const failure: { failed: boolean; error?: unknown } = { failed: false };
  const worker = async (): Promise<void> => {
    while (!failure.failed && next < deck.slideCount) {
      const index = next++;
      try {
        const slideDir = path.join(out, `slide-${index + 1}`);
        await mkdir(slideDir);
        const copy = path.join(slideDir, `slide${path.extname(filePath)}`);
        await writeFile(copy, deck.slideCopy(index));
        const remaining = deadline - Date.now();
        if (remaining <= 0)
          throw new Error(`Quick Look deck render exceeded ${QUICKLOOK_DECK_TIMEOUT_MS} ms`);
        const bundle = await quickLookBundle(
          copy,
          slideDir,
          quickLookDeadline("quicklook-slide", remaining),
          signal
        );
        if (!bundle?.files.includes("Preview.html"))
          throw new Error(`Quick Look produced no HTML for slide ${index + 1}`);
        previews[index] = await inlineAttachments(
          await readFile(path.join(bundle.dir, "Preview.html"), "utf8"),
          bundle.dir,
          signal
        );
        await rm(copy, { force: true });
      } catch (error) {
        if (!failure.failed) {
          failure.failed = true;
          failure.error = error;
          stopSiblings.abort();
        }
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(QUICKLOOK_DECK_CONCURRENCY, deck.slideCount) }, worker)
  );
  if (failure.failed) throw failure.error;
  return joinSlidePreviews(previews);
}

/** The file Quick Look reads: a .docx with placeholder table grids goes as a copy with real widths. */
async function quickLookSource(filePath: string, out: string): Promise<string> {
  if (path.extname(filePath).toLowerCase() !== ".docx") return filePath;
  const bytes = await readFile(filePath);
  const filled = docxWithTableWidths(bytes);
  if (filled === bytes) return filePath;
  const copy = path.join(out, "source", path.basename(filePath));
  await mkdir(path.dirname(copy), { recursive: true });
  await writeFile(copy, filled);
  return copy;
}

export async function renderWithQuickLook(
  filePath: string,
  kind: FileKind,
  signal: AbortSignal | undefined
): Promise<Buffer | null> {
  const out = await mkdtemp(path.join(tmpdir(), "mokun-ql-render-"));
  try {
    let html = kind === "presentation" ? await quickLookDeckHtml(filePath, out, signal) : null;
    if (html !== null) {
      html = withPrintCss(html, kind);
    } else {
      const source = await quickLookSource(filePath, out);
      const bundle = await quickLookBundle(source, out, quickLookDeadline("quicklook"), signal);
      if (!bundle) return null;
      const { dir, files } = bundle;
      // Some generators hand back a finished PDF.
      if (files.includes("Preview.pdf")) return await readFile(path.join(dir, "Preview.pdf"));
      if (!files.includes("Preview.html")) return null;
      const preview = await readFile(path.join(dir, "Preview.html"), "utf8");
      html =
        kind === "spreadsheet" || preview.includes('class="TabHeader"')
          ? await spreadsheetHtml(preview, dir, signal)
          : withPrintCss(await inlineAttachments(preview, dir, signal), kind);
    }
    const { renderHtmlToPdf } = await import("../browser-verify/render-export.js");
    return await renderHtmlToPdf(html, { cssPageSize: true });
  } catch (error) {
    console.warn(
      `[office-render] Quick Look failed for ${path.basename(filePath)}: ${unknownErrorMessage(error)}`
    );
    return null;
  } finally {
    await rm(out, { recursive: true, force: true }).catch((error: unknown) => {
      noteSuppressedError("quicklook-render.renderWithQuickLook", error, "best-effort");
      return undefined;
    });
  }
}
