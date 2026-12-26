import path from "node:path";

import { unknownErrorMessage } from "../utils/unknown-error.js";
import { DesignRefusalError, refuse, type DesignRefusal } from "./design-error.js";
import { PROJECT_DESIGN_SYSTEM_FILE } from "./design-pack.js";
import { renderDesignTokens } from "./design-system-tokens-markdown.js";
import { NO_IMPORT_REPORT, type DesignImportReporter } from "./design-system-import-progress.js";
import type { DesignWarning } from "./design-warning.js";
import {
  mokunLayoutFiles,
  composeFilesDesignSystem,
  decode,
  dirOf,
  firstHeading,
  firstParagraph,
  INDEX_FILE,
  markdownSwatches,
  parseIndex,
  parseTokens,
  shallowestDirWith,
  subtree,
  tokenSwatches,
  TOKENS_FILE
} from "./design-system-compose.js";
import {
  MARKDOWN_EXTENSIONS,
  README_FILE,
  readSource,
  refusedImport
} from "./design-system-source-read.js";

export { readFigImport } from "./design-system-source-read.js";
export {
  copyDesignSystem,
  withTokensStylesheet,
  writeDesignSystem
} from "./design-system-write.js";

/**
 * Read a design system the user picked (a folder, a `.zip`, one Markdown
 * file, a Figma `.fig` or a PowerPoint template) and write it as `DESIGN.md` (the text the
 * `mokun/design-system` history source serves) plus its files in
 * `design-system/` — into the design-system library
 * (`design-system-library.ts`) and from there into a project. The layout is read from structure only:
 *
 * - a system kept as files: the shallowest folder with a `design-system.json`
 *   index, else with a list-shaped `tokens.json` (e.g. a Claude Design System
 *   download, or a skill package holding one): `DESIGN.md` = that folder's
 *   README plus the tokens as tables, a component list and a file map.
 * - otherwise `DESIGN.md`, else `README.md`, else the only Markdown file: that
 *   text verbatim.
 * - a Figma file (told apart by its bytes, `fig-file.ts`) becomes a system kept
 *   as files: its styles, variables and usage-derived roles as `tokens.css` /
 *   `tokens.json`, its images as assets (`fig-design-system-files.ts`).
 * - a PowerPoint template, `.potx` or `.pptx` (a zip holding
 *   `ppt/presentation.xml`, told apart before the zip path): a system kept as
 *   files with the template itself, a layout catalog and pictures, the theme as
 *   tokens and the logos as assets (`design-system-office.ts`).
 *
 * Archive limits are the document plane's (`source-admission.ts`).
 */

export type DesignSystemImportLayout = "files" | "markdown";

/** A design system read from its source, not yet written anywhere. */
export interface ReadDesignSystem {
  title: string;
  /** First paragraph of its text (picker tooltip); may be empty. */
  summary: string;
  layout: DesignSystemImportLayout;
  /** `DESIGN.md` content. */
  markdown: string;
  /** Files kept beside `DESIGN.md` in `design-system/`, relative posix paths. */
  files: Map<string, Uint8Array>;
  /** Tokens rendered from `tokens.json` (files layout only). */
  tokens: number;
  /** First distinct opaque colors (`#RRGGBB`) — the picker's swatches. */
  swatches: string[];
  /** What the source could not carry over (no renderer, vector pictures, …). */
  warnings?: DesignWarning[];
}

export type ReadDesignSystemResult = { ok: true; system: ReadDesignSystem } | DesignRefusal;

/** Read a picked source without writing anything. */
export async function readDesignSystem(
  source: string,
  report: DesignImportReporter = NO_IMPORT_REPORT
): Promise<ReadDesignSystemResult> {
  try {
    const { files, name, warnings } = await readSource(path.resolve(source), report);
    report.phase("analyzing");
    const systemDir =
      shallowestDirWith(files, INDEX_FILE, (bytes) => parseIndex(bytes) !== null) ??
      shallowestDirWith(
        files,
        TOKENS_FILE,
        (bytes) => renderDesignTokens(parseTokens(bytes)) !== null
      );
    if (systemDir !== null) {
      const kept = subtree(files, systemDir);
      const tokensRaw = parseTokens(kept.get(TOKENS_FILE));
      const composed = composeFilesDesignSystem(
        kept,
        parseIndex(kept.get(INDEX_FILE)) ?? {},
        tokensRaw,
        name
      );
      const swatches = tokenSwatches(tokensRaw);
      return {
        ok: true,
        system: {
          ...composed,
          layout: "files",
          files: kept,
          swatches: swatches.length > 0 ? swatches : markdownSwatches(composed.markdown),
          ...(warnings?.length ? { warnings } : {})
        }
      };
    }

    const entryName = [PROJECT_DESIGN_SYSTEM_FILE, README_FILE].find(
      (candidate) => shallowestDirWith(files, candidate) !== null
    );
    const markdownFiles = [...files.keys()].filter((rel) =>
      MARKDOWN_EXTENSIONS.has(path.posix.extname(rel).toLowerCase())
    );
    let entry: string | null = null;
    if (entryName) {
      const dir = shallowestDirWith(files, entryName)!;
      entry = dir ? `${dir}/${entryName}` : entryName;
    } else if (markdownFiles.length === 1) {
      entry = markdownFiles[0]!;
    }
    if (!entry) {
      throw refusedImport("import_no_system");
    }
    const markdown = decode(files.get(entry));
    if (!markdown.trim()) throw refusedImport("import_empty", { file: entry });
    const kept = mokunLayoutFiles(subtree(files, dirOf(entry)), path.posix.basename(entry));
    return {
      ok: true,
      system: {
        title: firstHeading(markdown) || name,
        summary: firstParagraph(markdown),
        layout: "markdown",
        markdown,
        files: kept,
        tokens: 0,
        swatches: markdownSwatches(markdown)
      }
    };
  } catch (error) {
    return error instanceof DesignRefusalError
      ? error.refusal
      : refuse("import_failed", { detail: unknownErrorMessage(error) });
  }
}
