/**
 * A link no rule colors shows the browser's blue, which is unreadable on the dark ground of a
 * system. A page with links gets `a:link`, `a:visited` and `a:active` defaults in `@layer
 * defaults` (any rule of the page wins): with a system (the switch of
 * `design-pack-switch.mjs`) a link takes the color of the text around it and keeps the browser's
 * underline, so it reads wherever that text does; without one the system colors `LinkText`,
 * `VisitedText` and `ActiveText` are the browser's own link colors, so the page looks as before.
 */

import { scanPage } from "./design-pack-page-scan.mjs";
import { loadRuntimeSource } from "./lib/runtime-source.mjs";

const { DESIGN_SYSTEM_MARKER } = await loadRuntimeSource(
  () => import("../packages/runtime/src/design/design-system-marker.ts")
);

const TOKEN = "--mokun-link";
const DEFAULT_RULE =
  `@layer defaults{:root{${DESIGN_SYSTEM_MARKER}:initial}` +
  `a{${TOKEN}:var(${DESIGN_SYSTEM_MARKER}) currentcolor}` +
  `a:link{color:var(${TOKEN},LinkText)}a:visited{color:var(${TOKEN},VisitedText)}` +
  `a:link:active,a:visited:active{color:var(${TOKEN},ActiveText)}}`;

/** The page with the link defaults added when its markup has a link and they are not there yet. */
export function withPageLinks(html) {
  if (html.includes(TOKEN)) return html;
  const { styles, tags } = scanPage(html);
  const links = tags.some(
    (tag) => !tag.chrome && tag.name === "a" && tag.attrs.some((attr) => attr.name === "href")
  );
  if (!links) return html;
  const first = styles.find((s) => !s.chrome);
  const head = html.search(/<\/head\s*>/i);
  const at = first ? first.tag.start : head >= 0 ? head : 0;
  return `${html.slice(0, at)}<style>${DEFAULT_RULE}</style>\n${html.slice(at)}`;
}
