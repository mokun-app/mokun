/**
 * Compact accessibility / DOM snapshot for models without (or before) vision.
 * Caps size so it stays cheap in the tool-result budget.
 */

import { latinEquivalentCutIndex } from "../../utils/text-segmentation.js";
import { truncate } from "../../utils/text-utils.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";

/**
 * Snapshot size at the default window, scaled to the live one. Chars are Latin-character
 * equivalents of token cost, so a CJK page costs the same as a Latin one; the node cap is
 * the same budget counted in lines.
 */
const MAX_CHARS = 3_500; // @provenance derived
const MAX_NODES = 80; // @provenance derived

export type A11ySnapshotNode = {
  role?: string;
  name?: string;
  value?: string;
  children?: A11ySnapshotNode[];
};

function flatten(
  node: A11ySnapshotNode | null | undefined,
  depth: number,
  out: string[],
  budget: { nodes: number; maxNodes: number }
): void {
  if (!node || budget.nodes >= budget.maxNodes) return;
  const role = (node.role ?? "").trim();
  const name = truncate((node.name ?? "").trim(), 80, "");
  const value = truncate((node.value ?? "").trim(), 40, "");
  if (role || name) {
    budget.nodes += 1;
    const indent = "  ".repeat(Math.min(depth, 8));
    const bits = [role || "node", name ? `"${name}"` : "", value ? `=${value}` : ""]
      .filter(Boolean)
      .join(" ");
    out.push(`${indent}${bits}`);
  }
  for (const child of node.children ?? []) {
    if (budget.nodes >= budget.maxNodes) break;
    flatten(child, depth + 1, out, budget);
  }
}

/** Serialize Playwright accessibility.snapshot() into a compact indented tree. */
export function formatA11ySnapshot(root: A11ySnapshotNode | null | undefined): string {
  const lines: string[] = [];
  flatten(root, 0, lines, { nodes: 0, maxNodes: scaleToolBudget(MAX_NODES) });
  if (lines.length === 0) return "(empty accessibility tree)";
  const text = lines.join("\n");
  const cutAt = latinEquivalentCutIndex(text, scaleToolBudget(MAX_CHARS));
  return cutAt < text.length ? `${text.slice(0, cutAt)}\n…[a11y snapshot truncated]` : text;
}

/**
 * Browser-side expression: prefer accessibility tree when available, else a
 * cheap role/name walk of interactive elements.
 */
export const A11Y_SNAPSHOT_EXPRESSION = `(() => {
  const interactive = Array.from(
    document.querySelectorAll(
      'a[href], button, [role="button"], input, textarea, select, [role="dialog"], h1, h2, [aria-label]'
    )
  ).slice(0, 60);
  return interactive
    .map((el) => {
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role') || tag;
      const full = (
        el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        (el.textContent || '')
      )
        .replace(/\\s+/g, ' ')
        .trim();
      const name = Array.from(
        new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(full),
        (part) => part.segment
      )
        .slice(0, 60)
        .join('');
      return name ? role + ' "' + name + '"' : role;
    })
    .filter(Boolean)
    .join('\\n');
})()`;
