/**
 * Design tokens as a page declares them: custom properties on the top-level
 * `:root` (or `html`) rule of its stylesheets — inline `<style>` blocks and
 * linked local files, in document order. A rule nested in an at-rule other
 * than `@layer` (a dark-scheme or breakpoint override) is another state of the
 * token, not its value. A layered declaration (`@layer defaults`) is the
 * page's default and yields to an unlayered one of any stylesheet.
 */

import { declarationsOf, styleRules } from "../utils/css-rules.js";

export type DesignTokenKind = "color" | "length" | "number" | "text";

export interface DesignToken {
  name: string;
  value: string;
  kind: DesignTokenKind;
  /** Set when the user changed it (the edits block holds a value). */
  edited?: true;
}

export function tokenKind(value: string): DesignTokenKind {
  if (
    /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) ||
    /^(rgb|hsl)a?\(/i.test(value)
  ) {
    return "color";
  }
  if (/^-?\d*\.?\d+(px|rem|em|%|vh|vw|ch)$/i.test(value)) return "length";
  if (/^-?\d*\.?\d+$/.test(value)) return "number";
  return "text";
}

/** A custom property of the top-level `:root` / `html`, and whether it sits in an `@layer`. */
export interface RootCustomProperty {
  name: string;
  value: string;
  layered: boolean;
}

/** The custom properties a stylesheet declares on its top-level `:root` / `html`, in order. */
export function rootCustomPropertyDeclarations(css: string): RootCustomProperty[] {
  const found: RootCustomProperty[] = [];
  for (const { selectors, body, layered } of styleRules(css, (prelude) =>
    /^@layer\b/i.test(prelude)
  )) {
    if (!selectors.every((selector) => /^(?::root|html)$/i.test(selector))) continue;
    for (const declaration of declarationsOf(body)) {
      const match = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(declaration);
      if (match) {
        found.push({
          name: match[1]!,
          value: match[2]!.replace(/\s*!important$/i, ""),
          layered: layered === true
        });
      }
    }
  }
  return found;
}

/**
 * The root custom properties of several stylesheets as the cascade resolves them: the last
 * declaration wins, except that a layered one (a template's `@layer defaults`) never beats an
 * unlayered one of any sheet, so the system's stylesheet linked before the page's own styles
 * keeps its values. Names in order of first appearance.
 */
export function cascadedRootProperties(sheets: readonly string[]): Array<[string, string]> {
  const winners = new Map<string, RootCustomProperty>();
  for (const sheet of sheets) {
    for (const declaration of rootCustomPropertyDeclarations(sheet)) {
      const known = winners.get(declaration.name);
      if (known && !known.layered && declaration.layered) continue;
      winners.set(declaration.name, declaration);
    }
  }
  return [...winners.values()].map(({ name, value }) => [name, value]);
}

function attributeOf(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? (match[1] ?? match[2] ?? match[3]) : undefined;
}

/**
 * Every stylesheet of a page in document order: inline blocks, and linked
 * ones through `readLinked` (null = not readable here).
 */
export function pageStylesheets(
  html: string,
  readLinked?: (href: string) => string | null
): string[] {
  const sheets: string[] = [];
  for (const match of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>|<link\b[^>]*>/gi)) {
    if (match[1] !== undefined) {
      sheets.push(match[1]);
      continue;
    }
    const rel = attributeOf(match[0], "rel")?.toLowerCase().split(/\s+/);
    const href = attributeOf(match[0], "href");
    if (!rel?.includes("stylesheet") || !href || !readLinked) continue;
    const css = readLinked(href);
    if (css !== null) sheets.push(css);
  }
  return sheets;
}
