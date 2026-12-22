/**
 * HTML/SVG structural markup policy — comments are not document structure.
 *
 * Class of bug: starter scaffolds and docs put example tags (`<body class="…">`,
 * extra `<html>`) inside `<!-- … -->`. Detectors that regex the raw file treat
 * those as live roots and block writes or mis-route builds.
 */

import { removeSpans } from "../utils/text-utils.js";

/** Strip HTML/XML comments so structural scans see only live markup. */
export function stripHtmlComments(content: string): string {
  return removeSpans(content, /<!--/g, /--!?>/g);
}

/**
 * Strip `<script>` / `<style>` bodies (tags kept empty) so class/shape scanners
 * do not treat JS/CSS string fragments as live markup.
 *
 * Class of bug: starters build icon classes via concat
 * (`'<i class="ph ph-' + …`) — fidelity then flags ghost tokens like `.ph-'`.
 */
export function stripHtmlScriptAndStyleBodies(content: string): string {
  return content
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "<script></script>")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "<style></style>");
}

/** Comments + script/style bodies removed — live markup only for attribute scans. */
export function stripHtmlToLiveMarkup(content: string): string {
  return stripHtmlScriptAndStyleBodies(stripHtmlComments(content));
}

/**
 * Errors when an HTML/SVG file has more than one live document root of a kind.
 * Comments are ignored — documented example tags do not count.
 */
export function findDocumentRootErrors(relativePath: string, content: string): string[] {
  const ext = relativePath.includes(".")
    ? relativePath.slice(relativePath.lastIndexOf(".")).toLowerCase()
    : "";
  const errors: string[] = [];

  if ([".html", ".htm", ".xhtml"].includes(ext)) {
    const markup = stripHtmlComments(content);
    const rootCounts: Array<[string, RegExp]> = [
      ["doctype", /<!doctype\b/gi],
      ["html root", /<html\b/gi],
      ["head section", /<head\b/gi],
      ["body section", /<body\b/gi]
    ];
    for (const [label, regex] of rootCounts) {
      const count = [...markup.matchAll(regex)].length;
      if (count > 1) {
        errors.push(`Document contains ${count} ${label} declarations.`);
      }
    }
  }

  if (ext === ".svg") {
    const count = [...stripHtmlComments(content).matchAll(/<svg\b/gi)].length;
    if (count > 1) {
      errors.push(`SVG contains ${count} root <svg> elements.`);
    }
  }

  return errors;
}
