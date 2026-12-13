/**
 * A page that paints no background of its own shows the browser's canvas, which is white in
 * every design system: the light text of a dark system lands on it. The stager gives such a
 * page the system's canvas: `background` and `color` of `html` follow `--bg` / `--fg` inside
 * `@layer defaults`, behind the system switch (`--design-system`, empty with a system, invalid
 * without), so any rule of the page, layered or not, wins and a page without a system computes
 * exactly as before: the fallbacks are what an invalid declaration would compute to, spelled out
 * so the read has a value without a system.
 */

import {
  atRuleName,
  isDefaultsLayer,
  isKeyframesName,
  isPageRule,
  pageElements,
  parseCss
} from "./design-pack-css.mjs";
import { scanPage } from "./design-pack-page-scan.mjs";

const BACKGROUND = /^background(?:-color|-image)?$/i;
const NO_PAINT = /^(?:transparent|none|initial|unset|inherit)$/i;
export const PAGE_BACKGROUND_RULE =
  "@layer defaults{html{--canvas-bg:var(--design-system) var(--bg);--canvas-fg:var(--design-system) var(--fg);" +
  "background:var(--canvas-bg,initial);color:var(--canvas-fg,unset)}}";

/** Whether a rule of the sheet (or a declaration list) paints a background on a page element. */
function paintsPage(css, page) {
  let painted = false;
  const visit = (items, ancestors) => {
    for (const item of items) {
      if (item.kind !== "block") continue;
      const at = atRuleName(item.prelude);
      if (at === null) {
        if (!isPageRule(item, ancestors, page)) continue;
        painted ||= item.items.some(
          (x) =>
            x.kind === "declaration" &&
            BACKGROUND.test(x.name) &&
            !NO_PAINT.test(css.slice(x.valueStart, x.valueEnd).trim())
        );
      } else if (!isKeyframesName(at) && !["font-face", "property"].includes(at)) {
        visit(item.items, isDefaultsLayer(item.prelude) ? ancestors : [...ancestors, item.prelude]);
      }
    }
  };
  visit(parseCss(css), []);
  return painted;
}

/**
 * The page with the canvas rule added when no style of the page (its `<style>` blocks, chrome
 * included, `sheets` — the CSS of its local stylesheets — and the `style` attribute of `<html>` /
 * `<body>`) paints a background on `<html>`, `<body>` or a rule that can only match them.
 */
export function withPageBackground(html, sheets = []) {
  const { styles, tags } = scanPage(html);
  const page = pageElements(tags);
  const sources = [...styles.map((s) => s.text), ...sheets];
  if (sources.some((css) => paintsPage(css, page))) return html;
  const inline = tags
    .filter((t) => t.name === "html" || t.name === "body")
    .some((t) =>
      t.attrs.some(
        (a) =>
          a.name === "style" &&
          parseCss(a.value).some((x) => x.kind === "declaration" && BACKGROUND.test(x.name))
      )
    );
  if (inline) return html;
  const first = styles.find((s) => !s.chrome);
  const head = html.search(/<\/head\s*>/i);
  const at = first ? first.tag.start : head >= 0 ? head : 0;
  return `${html.slice(0, at)}<style>${PAGE_BACKGROUND_RULE}</style>\n${html.slice(at)}`;
}
