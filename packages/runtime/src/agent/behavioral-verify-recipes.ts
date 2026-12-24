/**
 * Thin structural behavioral recipes for vanilla web auto-verify.
 *
 * Evidence plane only: page loads, shell mounts, primary control is clickable.
 * No genre sniff (canvas games, pixel "drawn content", keyboard physics) —
 * those belong in an explicit model/contract assert or `.mokun/regressions.json`,
 * not in auto-merge.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { BrowserVerifyClick, BrowserVerifyEvaluate } from "../tools/browser-verify-runner.js";
import { detectHtmlEntry, isServedSource } from "../tools/workspace/workspace-static-serve.js";
import { listHtmlLinkedScripts } from "../tools/vanilla-web-project.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type BehavioralRecipeId =
  "dom_interactive" | "form_interactive" | "spa_shell" | "static_page";

export interface BehavioralVerifyRecipe {
  id: BehavioralRecipeId;
  label: string;
  htmlPath?: string;
  evaluate: BrowserVerifyEvaluate[];
  postClickEvaluate?: BrowserVerifyEvaluate[];
  clicks: BrowserVerifyClick[];
  waitAfterLoadMs?: number;
}

/** Structural HTML cues only — not animation/game/genre classifiers. */
const FORM_RE = /<form\b|type=["']submit["']/i;
const SPA_RE = /\bcreateRoot\s*\(|\bcreateApp\s*\(|id=["'](?:root|app)["']/i;
const PRIMARY_CONTROL_RE =
  /<button\b|role=["']button["']|\bclass=["'][^"']*\bbtn\b|type=["'](?:button|submit)["']/i;

/** Primary CTA — general interactive control, not product-specific ids. */
export const PRIMARY_INTERACTION_CLICK: BrowserVerifyClick = {
  selector: "button, [role='button'], .btn, input[type='button'], input[type='submit'], a.btn",
  description: "primary interactive control",
  wait_after_ms: 400
};

const BODY_RENDERED: BrowserVerifyEvaluate = {
  expression: "document.body && document.body.children.length > 0",
  label: "body rendered"
};

/**
 * Text anywhere on the page, including open shadow roots: `innerText` stops
 * at a shadow host, so a page rendered by a web component (e.g. the
 * whiteboard editor) read as blank.
 */
const VISIBLE_TEXT: BrowserVerifyEvaluate = {
  expression:
    "!!document.body && (function hasText(root) { " +
    "for (const el of root.children) { if (!/^(SCRIPT|STYLE|TEMPLATE)$/.test(el.tagName) && (el.innerText || '').trim().length > 0) return true; } " +
    "for (const el of root.querySelectorAll('*')) { if (el.shadowRoot && hasText(el.shadowRoot)) return true; } " +
    "return false; })(document.body)",
  label: "visible text"
};

const PAGE_STILL_ALIVE: BrowserVerifyEvaluate = {
  expression: "!!(document.body && document.body.isConnected && document.body.children.length > 0)",
  label: "page still rendered after interaction"
};

async function readWorkspaceSnippet(
  workspaceRoot: string,
  relPaths: string[],
  maxChars = 60_000
): Promise<string> {
  const chunks: string[] = [];
  let total = 0;
  for (const rel of relPaths.slice(0, 16)) {
    try {
      const text = await readFile(path.join(workspaceRoot, rel), "utf8");
      chunks.push(text);
      total += text.length;
      if (total >= maxChars) break;
    } catch (error) {
      noteSuppressedError("behavioral-verify-recipes.readWorkspaceSnippet", error, "probe");
    }
  }
  return chunks.join("\n");
}

/**
 * Pick a thin structural recipe. Order: form → SPA shell → DOM primary control → static.
 * Canvas / rAF / player / gameState never select a recipe — decorative canvases must
 * not inherit interaction physics.
 */
export function pickBehavioralRecipeFromSnippet(snippet: string): BehavioralRecipeId {
  if (FORM_RE.test(snippet)) return "form_interactive";
  if (SPA_RE.test(snippet)) return "spa_shell";
  if (PRIMARY_CONTROL_RE.test(snippet)) return "dom_interactive";
  return "static_page";
}

/**
 * Auto-merged asserts test only what a page of that recipe must have. Resource
 * presence (scripts, styles, images) is never asserted here: a page that declares
 * none cannot fail it, and one whose declared resource fails to load already fails
 * through the run's console and network error evidence.
 */
export function buildBehavioralRecipe(
  id: BehavioralRecipeId,
  options?: { includePrimaryClick?: boolean }
): BehavioralVerifyRecipe {
  const includePrimaryClick = options?.includePrimaryClick !== false;
  const primaryClicks = includePrimaryClick ? [PRIMARY_INTERACTION_CLICK] : [];

  switch (id) {
    case "dom_interactive":
      return {
        id,
        label: "DOM interactive control",
        waitAfterLoadMs: 300,
        evaluate: [BODY_RENDERED, VISIBLE_TEXT],
        clicks: primaryClicks,
        ...(includePrimaryClick ? { postClickEvaluate: [PAGE_STILL_ALIVE] } : {})
      };
    case "form_interactive":
      return {
        id,
        label: "Form / input flow",
        evaluate: [
          {
            expression: "document.querySelector('form, input, textarea, select') !== null",
            label: "form control present"
          }
        ],
        clicks: [
          {
            selector: "button[type='submit'], input[type='submit'], form button",
            description: "submit"
          }
        ]
      };
    case "spa_shell":
      return {
        id,
        label: "SPA shell",
        waitAfterLoadMs: 1200,
        evaluate: [
          {
            expression: "document.querySelector('#root, #app, [data-testid=\"app\"]') !== null",
            label: "app mount node"
          },
          BODY_RENDERED
        ],
        clicks: []
      };
    default:
      return {
        id: "static_page",
        label: "Static page",
        evaluate: [VISIBLE_TEXT],
        clicks: []
      };
  }
}

/** Sniff HTML entry and return a thin structural browser-verify recipe. */
export async function sniffBehavioralVerifyRecipe(options: {
  workspaceRoot: string;
  changedFiles: string[];
}): Promise<BehavioralVerifyRecipe | null> {
  const changedHtmlPath = options.changedFiles.find(
    (p) => /\.html?$/i.test(p.replace(/\\/g, "/")) && !isServedSource(options.workspaceRoot, p)
  );
  const entry = await detectHtmlEntry(options.workspaceRoot, changedHtmlPath);
  if (!entry) return null;

  const linked = await listHtmlLinkedScripts(options.workspaceRoot, entry.htmlPath);
  const relPaths = [
    entry.htmlPath,
    ...(linked?.scripts ?? []),
    ...options.changedFiles.filter((p) => /\.(?:html?|[cm]?[jt]sx?|vue|svelte)$/i.test(p))
  ];
  const snippet = await readWorkspaceSnippet(options.workspaceRoot, [...new Set(relPaths)]);
  if (!snippet.trim()) return null;

  const id = pickBehavioralRecipeFromSnippet(snippet);
  const includePrimaryClick = PRIMARY_CONTROL_RE.test(snippet);
  return {
    ...buildBehavioralRecipe(id, { includePrimaryClick }),
    htmlPath: entry.htmlPath
  };
}
