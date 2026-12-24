/**
 * The page (or one region of it) as an accessibility tree whose elements carry
 * refs (`[ref=e12]`) that click / type / scroll accept as a target. A tree
 * beyond the model-facing budget is not cut off at the tail: it first shrinks
 * to its interactive elements and headings (what an action can address), and
 * only then is capped — with the regions to scope to named in the note.
 */

import type { Locator, Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import { settleBeforeRead } from "./browser-pane-settle.js";
import { resolveBrowserPaneTarget, validateBrowserPaneTarget } from "./browser-pane-targets.js";
import { capText } from "./browser-pane-text.js";
import type { BrowserPaneTarget } from "./browser-pane-types.js";

/**
 * Model-facing snapshot limit in Latin-character equivalents, sized for the
 * default window; `scaleToolBudget` scales it to the live one.
 * @provenance cap
 */
export const SNAPSHOT_MAX_CHARS = 6_000;

/**
 * Regions named in a truncation note for the model to scope to.
 * @provenance cap
 */
const SCOPE_HINT_REGIONS = 8;

export interface PaneSnapshotOptions {
  /** Scope the tree to this element's subtree (ref, selector, role+name or text). */
  target?: BrowserPaneTarget;
  /** Keep only this many levels below the scope. */
  depth?: number;
}

/** ARIA roles an action can address. */
export const INTERACTIVE_ROLES: ReadonlySet<string> = new Set([
  "link",
  "button",
  "textbox",
  "searchbox",
  "combobox",
  "checkbox",
  "radio",
  "switch",
  "slider",
  "spinbutton",
  "tab",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "option",
  "treeitem"
]);

/** Roles that name a region worth scoping to. */
const REGION_ROLES: ReadonlySet<string> = new Set([
  "banner",
  "navigation",
  "main",
  "complementary",
  "contentinfo",
  "dialog",
  "alertdialog",
  "region",
  "form",
  "search",
  "table",
  "grid",
  "listbox",
  "tabpanel",
  "tree",
  "menu"
]);

const NODE_LINE = /^(\s*)- ([\w/-]+)(?: ("(?:[^"\\]|\\.)*"))?((?: \[[^\]]*\])*)(?::(?: (.*))?)?$/;
const REF = /\[ref=(\w+)\]/;

/** A quoted snapshot string decoded; anything else as it stands. */
export function unquoteAria(value: string): string {
  if (!value.startsWith('"')) return value;
  try {
    return String(JSON.parse(value));
  } catch (error) {
    noteSuppressedError("browser-pane-snapshot.unquoteAria", error, "probe");
    return value.slice(1, -1);
  }
}

/** One line of an `ai` ARIA snapshot (`- link "Docs" [ref=e4] [cursor=pointer]: text`). */
export interface AriaLine {
  /** Leading spaces: the nesting. */
  depth: number;
  role: string;
  /** The name as written, quotes included; empty without one. */
  rawName: string;
  name: string;
  ref?: string;
  /** The text after the colon, decoded. */
  inline: string;
}

/** The one reader of a snapshot line; undefined for a line that is no node. */
export function parseAriaLine(line: string): AriaLine | undefined {
  const match = NODE_LINE.exec(line);
  if (!match) return undefined;
  const [, indent = "", role = "", rawName = "", flags = "", rawInline] = match;
  const ref = REF.exec(flags)?.[1];
  return {
    depth: indent.length,
    role,
    rawName,
    name: rawName ? unquoteAria(rawName) : "",
    ...(ref ? { ref } : {}),
    inline: rawInline ? unquoteAria(rawInline.trim()) : ""
  };
}

/** The refs are the point; the pointer-cursor flag is noise on every link. */
function tidy(raw: string): string {
  return raw.replace(/ \[cursor=pointer\]/g, "").trim() || "(empty page)";
}

/** Interactive elements, headings and regions only — each with its ref — one per line. */
function interactiveOutline(tree: string): string {
  const kept: string[] = [];
  for (const line of tree.split("\n")) {
    const node = parseAriaLine(line);
    if (!node?.ref) continue;
    if (
      INTERACTIVE_ROLES.has(node.role) ||
      REGION_ROLES.has(node.role) ||
      node.role === "heading"
    ) {
      kept.push(line.trim().replace(/:$/, ""));
    }
  }
  return kept.join("\n");
}

function regionsOf(tree: string): string {
  const regions: string[] = [];
  for (const line of tree.split("\n")) {
    const node = parseAriaLine(line);
    if (node?.ref && REGION_ROLES.has(node.role)) {
      regions.push(`${node.role}${node.rawName ? ` ${node.rawName}` : ""} [${node.ref}]`);
      if (regions.length === SCOPE_HINT_REGIONS) break;
    }
  }
  return regions.join(", ");
}

/** Fit a tree to the budget: whole, else interactive outline, else capped with a scoping note. */
export function fitSnapshot(raw: string, limit: number): { snapshot: string; truncated: boolean } {
  const tree = tidy(raw);
  const whole = capText(tree, limit);
  if (!whole.truncated) return { snapshot: tree, truncated: false };
  const outline = interactiveOutline(tree);
  const body = outline ? capText(outline, limit) : whole;
  const regions = regionsOf(tree);
  const scope = `scope it with ref, selector or role+name${regions ? ` (regions: ${regions})` : ""}`;
  if (body.truncated) {
    return {
      snapshot: `${body.text}\n… [truncated at ${limit} chars — ${scope}]`,
      truncated: true
    };
  }
  const note = `[over the ${limit}-char cap: interactive elements and headings only — ${scope} to see a region in full]`;
  return { snapshot: `${note}\n${body.text}`, truncated: true };
}

async function scopeOf(page: Page, target: BrowserPaneTarget | undefined): Promise<Locator> {
  if (!target) return page.locator("body");
  const validated = validateBrowserPaneTarget(target);
  if (!validated.ok) throw new Error(validated.error);
  if (validated.kind === "point")
    throw new Error("snapshot cannot scope to x,y; pass ref, selector, role+name or text.");
  const resolved = await resolveBrowserPaneTarget(page, validated);
  if (resolved.kind !== "locator") {
    throw new Error(
      resolved.kind === "missing" ? resolved.error : "snapshot target is not an element."
    );
  }
  return resolved.locator;
}

export async function pageSnapshot(
  page: Page,
  options: PaneSnapshotOptions = {}
): Promise<{ snapshot: string; truncated: boolean }> {
  await settleBeforeRead(page);
  const scope = await scopeOf(page, options.target);
  const depth =
    options.depth !== undefined && Number.isFinite(options.depth)
      ? { depth: Math.max(1, Math.floor(options.depth)) }
      : {};
  const raw = await withPaneDeadline("read", (timeout) =>
    scope.ariaSnapshot({ mode: "ai", timeout, ...depth })
  );
  return fitSnapshot(raw, scaleToolBudget(SNAPSHOT_MAX_CHARS));
}
