import { documentParts } from "../utils/html-tree.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "./design-pack.js";
import { designSystemRefs } from "./design-system-page-copy.js";
import { topLevelStylesheets } from "./project-design-system-files.js";

/**
 * Putting a design system's stylesheet on a page: the one place that knows
 * where the link goes. It comes before the page's first `<style>`, so a
 * page's own unlayered rules still follow it and its `@layer defaults`
 * values yield to the system's.
 */

/** The stylesheet a page of a project links from `filesDir` (its `design-system/` folder), or null without one. */
export function pageStylesheetOf(filesDir: string): string | null {
  return topLevelStylesheets(filesDir)[0] ?? null;
}

/**
 * `html` with `<link rel="stylesheet" href="design-system/<file>">` in `<head>`;
 * unchanged when the page links that file already. `rules` (CSS the link needs
 * beside it, such as font faces) follows the link in a `<style>` of its own.
 */
export function linkSystemStylesheet(html: string, file: string, rules?: string): string {
  const href = `${PROJECT_DESIGN_SYSTEM_DIR}/${file}`;
  if (designSystemRefs(html).includes(href)) return html;
  const link =
    `<link rel="stylesheet" href="${href}">` +
    (rules ? `<style>${rules.replace(/<\/style/gi, "<\\/style")}</style>` : "");
  const { html: page, head } = documentParts(html);
  const firstStyle = head?.children.find((c) => c.kind === "element" && c.tag === "style");
  const at = firstStyle ? firstStyle.start : head ? head.contentEnd : (page?.contentStart ?? 0);
  return `${html.slice(0, at)}${link}\n${html.slice(at)}`;
}
