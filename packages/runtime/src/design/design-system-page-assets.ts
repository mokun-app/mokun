import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { isCompleteHtmlPage } from "../utils/html-tree.js";
import { chatProjectRootOf } from "../workspace/chat-session-layout.js";
import { withDeadline } from "../utils/deadline.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "./design-pack.js";
import {
  DESIGN_FONT_WAIT_MS,
  ensureDesignSystemFonts,
  missingFontFamilies,
  type DesignFontsResult
} from "./design-system-fonts.js";
import { designSystemApplies } from "./design-project-fact.js";
import { flowKitFindings } from "./design-page-kit-flow.js";
import {
  kitUseFindings,
  loadDesignKit,
  measureKitUse,
  readDeckPageFacts
} from "./design-page-kit-use.js";
import {
  copyDesignSystemNextToPage,
  designSystemRefs,
  type PageAssetSync
} from "./design-system-page-copy.js";
import { loadProjectDesignSystem, NO_STYLESHEET_OUTPUT_TYPES } from "./project-design-system.js";

/**
 * A design project's pages link the design system by the path
 * `design-system/<file>` relative to the page; `design-system-page-copy.ts`
 * copies each linked file from the project's `design-system/` folder next to
 * the page — and, for a stylesheet, the fonts and images it loads in turn. The preview serves only
 * the page's own folder, and PDF / PNG / HTML / ZIP / video exports read only
 * that folder, so a file next to the page is the one place every one of them
 * finds it. Pages never copy files themselves (a model cannot copy a binary
 * font), and a token value is never retyped.
 *
 * The copy runs in the executor write plane after a page write succeeded
 * (`prepareDesignPageAssets`, every copy checkpointed through the call's
 * sink, so rewind removes it); the chat post-write plane only checks and
 * traces (`runDesignPageAssetsCheck`). Fail open: a failed copy never fails
 * the write.
 */

const PREFIX = `${PROJECT_DESIGN_SYSTEM_DIR}/`;
/** The font fetch was still running when the write's wait ended. */
const LATE = Symbol("late");

/** `copyDesignSystemNextToPage` for a page of a design project or a chat project with a system; null elsewhere. */
export function syncDesignSystemPageAssets(
  workspaceRoot: string,
  pageAbs: string,
  html: string,
  /** Checkpoint capture before each copy; a throw skips that file. */
  beforeCopy?: (targetAbs: string) => void
): PageAssetSync | null {
  if (!designSystemApplies(workspaceRoot)) return null;
  return copyDesignSystemNextToPage(chatProjectRootOf(workspaceRoot), pageAbs, html, beforeCopy);
}

/**
 * Executor write plane, after a successful write: when it wrote pages of a
 * design project, give the system its font files (bounded wait, fail open —
 * `ensureDesignSystemFonts`) and copy what each page links next to it. A fetch
 * that outlives the wait still reaches these pages: when it settles, the pages
 * take the rules and files it added (that copy is no part of the write's
 * checkpoint, which is closed by then).
 */
export async function prepareDesignPageAssets(input: {
  workspaceRoot: string;
  /** Absolute paths this call wrote. */
  written: readonly string[];
  beforeCopy?: (targetAbs: string) => void;
  ensureFonts?: (projectRoot: string) => Promise<DesignFontsResult>;
  /** How long the write waits for the fonts. */
  waitMs?: number;
}): Promise<void> {
  const pages = [...new Set(input.written.filter((abs) => /\.html?$/i.test(abs)))];
  if (pages.length === 0 || !designSystemApplies(input.workspaceRoot)) return;
  const fonts = (input.ensureFonts ?? ensureDesignSystemFonts)(
    chatProjectRootOf(input.workspaceRoot)
  );
  const settled = await withDeadline(fonts, input.waitMs ?? DESIGN_FONT_WAIT_MS, LATE);
  const copy = (beforeCopy?: (targetAbs: string) => void): void => {
    for (const abs of pages) {
      const html = readPage(abs);
      if (html !== null) syncDesignSystemPageAssets(input.workspaceRoot, abs, html, beforeCopy);
    }
  };
  copy(input.beforeCopy);
  if (settled === LATE) {
    void fonts
      .then(() => copy())
      .catch((error: unknown) =>
        noteSuppressedError("design-system-page-assets.late-fonts", error, "best-effort")
      );
  }
}

function readPage(abs: string): string | null {
  try {
    return readFileSync(abs, "utf8");
  } catch (error) {
    noteSuppressedError("design-system-page-assets.read-page", error, "best-effort");
    return null;
  }
}

/** Linked design-system files of a page that are not next to it (read only). */
function missingPageAssets(pageAbs: string, html: string): { linked: number; missing: string[] } {
  const refs = designSystemRefs(html);
  const pageDir = path.dirname(path.resolve(pageAbs));
  return {
    linked: refs.length,
    missing: refs.filter(
      (rel) => !statSync(path.join(pageDir, ...rel.split("/")), { throwIfNoEntry: false })?.isFile()
    )
  };
}

const reportedUnlinked = new WeakMap<object, Set<string>>();

/**
 * Complete pages of a design project that link none of its design system,
 * while the system has a token stylesheet: traced as findings, and reported
 * once per page per run. Pages of the system itself and of output types that
 * cannot link a stylesheet are exempt. Report only; fails open.
 */
function checkUnlinkedPages(
  input: {
    workspaceRoot: string;
    runKey?: object;
    report?: (message: string) => void;
    onChecked: (
      check: "design_page_assets",
      subject: string,
      outcome: "findings",
      findings: number
    ) => void;
  },
  pages: ReadonlyArray<{ abs: string; subject: string }>
): void {
  try {
    const system = loadProjectDesignSystem(input.workspaceRoot);
    const sheet = system?.stylesheets?.[0];
    if (!system?.filesDir || !sheet || NO_STYLESHEET_OUTPUT_TYPES.has(system.outputType ?? "")) {
      return;
    }
    const reported = input.runKey
      ? (reportedUnlinked.get(input.runKey) ?? new Set<string>())
      : null;
    if (input.runKey && reported) reportedUnlinked.set(input.runKey, reported);
    for (const { abs, subject } of pages) {
      const inside = path.relative(system.filesDir, abs);
      if (inside && !inside.startsWith("..") && !path.isAbsolute(inside)) continue;
      input.onChecked("design_page_assets", subject, "findings", 1);
      if (reported?.has(abs)) continue;
      reported?.add(abs);
      input.report?.(
        `[RENDER CHECK] ${subject} does not link the project's design system: link ${PREFIX}${sheet} in <head> and use its custom properties instead of literal values. This check does not block anything.`
      );
    }
  } catch (error) {
    noteSuppressedError("design-system-page-assets.unlinked", error, "best-effort");
  }
}

const reportedKitUse = new WeakMap<object, Set<string>>();

/**
 * Complete pages of a design project whose system has components or icons:
 * does the page use that kit? A deck is measured slide by slide against the
 * slide components (`design-page-kit-use.ts`); every page, a deck too, is
 * measured against the components built from code by their mark alone
 * (`design-page-kit-flow.ts`). Traced
 * as one row per page judged; a deck that builds on none of the components, or
 * draws most of its icons itself, and a page that takes none of the code
 * components, is reported once per page per run. Report only; fails open.
 */
function checkKitUse(
  input: {
    workspaceRoot: string;
    runKey?: object;
    report?: (message: string) => void;
    onChecked: (
      check: "design_kit",
      subject: string,
      outcome: "clean" | "findings",
      findings: number
    ) => void;
  },
  pages: ReadonlyArray<{ abs: string; subject: string; html: string }>
): void {
  try {
    const filesDir = path.join(chatProjectRootOf(input.workspaceRoot), PROJECT_DESIGN_SYSTEM_DIR);
    const reported = input.runKey ? (reportedKitUse.get(input.runKey) ?? new Set<string>()) : null;
    if (input.runKey && reported) reportedKitUse.set(input.runKey, reported);
    let kit: ReturnType<typeof loadDesignKit> | undefined;
    for (const { abs, subject, html } of pages) {
      const inside = path.relative(filesDir, abs);
      if (
        (inside && !inside.startsWith("..") && !path.isAbsolute(inside)) ||
        !isCompleteHtmlPage(html)
      ) {
        continue;
      }
      const facts = readDeckPageFacts(html);
      const flow = flowKitFindings(html, filesDir);
      let findings: string[];
      if (facts) {
        kit ??= loadDesignKit(filesDir);
        if (!kit && !flow) continue;
        findings = [
          ...(kit ? kitUseFindings(measureKitUse(facts, kit), kit) : []),
          ...(flow ?? [])
        ];
      } else {
        if (!flow) continue;
        findings = flow;
      }
      input.onChecked(
        "design_kit",
        subject,
        findings.length > 0 ? "findings" : "clean",
        findings.length
      );
      if (findings.length === 0 || reported?.has(abs)) continue;
      reported?.add(abs);
      input.report?.(
        `[RENDER CHECK] ${subject} does not use the project's design-system kit: ${findings.join("; ")}. This check does not block anything.`
      );
    }
  } catch (error) {
    noteSuppressedError("design-system-page-assets.kit-use", error, "best-effort");
  }
}

/**
 * Chat post-write plane: one trace row per design-project page that links
 * the design system (are its files next to it?) and one for font families
 * the system still names without a file. A complete page that links none of
 * a system with a token stylesheet is traced and, once per page per run,
 * reported through `report` (the render check's history line); a complete
 * page is also checked against the system's components and icons
 * (`checkKitUse`).
 */
export function runDesignPageAssetsCheck(input: {
  workspaceRoot: string;
  writes: ReadonlyArray<{ path: string }>;
  /** Scopes the "reported once" memory (the loop context). */
  runKey?: object;
  report?: (message: string) => void;
  onChecked: (
    check: "design_page_assets" | "design_fonts" | "design_kit",
    subject: string,
    outcome: "clean" | "findings" | "unavailable",
    findings: number
  ) => void;
}): void {
  const pages = [
    ...new Set(
      input.writes
        .filter((write) => /\.html?$/i.test(write.path))
        .map((write) => path.resolve(input.workspaceRoot, write.path))
    )
  ];
  if (pages.length === 0 || !designSystemApplies(input.workspaceRoot)) return;
  let linksSystem = false;
  const unlinked: Array<{ abs: string; subject: string }> = [];
  const read: Array<{ abs: string; subject: string; html: string }> = [];
  for (const abs of pages) {
    const html = readPage(abs);
    if (html === null) continue;
    const { linked, missing } = missingPageAssets(abs, html);
    const subject = path.relative(input.workspaceRoot, abs).split(path.sep).join("/");
    read.push({ abs, subject, html });
    if (linked === 0) {
      if (isCompleteHtmlPage(html)) unlinked.push({ abs, subject });
      continue;
    }
    linksSystem = true;
    input.onChecked(
      "design_page_assets",
      subject,
      missing.length > 0 ? "findings" : "clean",
      missing.length
    );
  }
  if (unlinked.length > 0) checkUnlinkedPages(input, unlinked);
  checkKitUse(input, read);
  if (!linksSystem) return;
  const tokens = readPage(
    path.join(chatProjectRootOf(input.workspaceRoot), PROJECT_DESIGN_SYSTEM_DIR, "tokens.css")
  );
  if (tokens === null) return;
  const families = missingFontFamilies(tokens);
  input.onChecked(
    "design_fonts",
    `${PROJECT_DESIGN_SYSTEM_DIR}/tokens.css`,
    families.length > 0 ? "findings" : "clean",
    families.length
  );
}
