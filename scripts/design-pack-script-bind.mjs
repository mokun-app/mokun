/**
 * Script colors under the template token contract (rule 3 for page scripts): the rewrite a
 * `roles.json` drives (`bindScriptColors`) and the check (`scriptColorFindings`), both on the
 * sites `scriptColorSites` finds in the page's inline scripts and in the local `.js` files it
 * links.
 *
 * A color that is a whole string becomes a call of the page's resolver (`__mokunColor("var(--accent)")`,
 * see `design-pack-color-resolver.mjs`); a color inside longer CSS text becomes the expression
 * itself; `0xRRGGBB` and GLSL `vec3(r, g, b)` literals are rewritten only when `roles.json` lists
 * that literal (`numbers`).
 */

import {
  RESOLVER_ATTRIBUTE,
  RESOLVER_BLOCK,
  RESOLVER_NAME
} from "./design-pack-color-resolver.mjs";
import { withAlpha } from "./design-pack-color.mjs";
import { applyEdits } from "./design-pack-css.mjs";
import { isJavaScript, localScripts, scanPage } from "./design-pack-page-scan.mjs";
import { scriptColorSites } from "./design-pack-script-colors.mjs";
import { colorReference } from "./design-pack-template-bind.mjs";

/** The key a `roles.json` uses for a script number: `0xRRGGBB`, or `vec3:r,g,b` for GLSL. */
export const numberKey = (site) =>
  site.kind === "vec3" ? `vec3:${site.vec.map((v) => v.toFixed(4)).join(",")}` : site.text;

/** The script sources of a page: inline blocks (page offsets) and linked files, `{ label, text, start, file, firstLine }`. */
export function scriptSources(html, scripts, tags, files) {
  const inline = scripts
    .filter((s) => !s.chrome && isJavaScript(s.tag) && !s.tag.attrs.some((a) => a.name === "src"))
    .map((s, i) => ({
      label: `script #${i + 1}`,
      text: s.text,
      start: s.start,
      file: null,
      firstLine: html.slice(0, s.start).split("\n").length
    }));
  const seen = new Set();
  const linked = localScripts(tags)
    .filter(({ tag, src }) => !tag.chrome && files.has(src) && !seen.has(src) && seen.add(src))
    .map(({ src }) => ({ label: src, text: files.get(src), start: 0, file: src, firstLine: 1 }));
  return [...inline, ...linked];
}

const quoted = (expr) => JSON.stringify(expr);

function replacement(site, expr) {
  if (site.kind === "text") return expr;
  if (site.kind === "alpha") {
    return `${RESOLVER_NAME}(\`${withAlpha(expr, `(\${${site.substitution}})`)}\`)`;
  }
  if (site.kind === "number") return `${RESOLVER_NAME}.number(${quoted(expr)})`;
  if (site.kind === "vec3") return `\${${RESOLVER_NAME}.vec3(${quoted(expr)})}`;
  return `${RESOLVER_NAME}(${quoted(expr)})`;
}

/**
 * Edits (`{ start, end, text, file }`) that turn the mapped script colors into roles, and whether
 * the page needs its resolver. Unmapped colors stay as they are; the check reports them.
 */
export function bindScriptColors(sources, state) {
  const edits = [];
  let resolver = false;
  for (const source of sources) {
    for (const site of scriptColorSites(source.text)) {
      const number = site.kind === "number" || site.kind === "vec3";
      const mapped = number
        ? state.roles.numbers.get(numberKey(site))
        : colorReference(
            { color: site.color, text: site.text },
            { state, root: site.kind !== "text" },
            state.orphans
          );
      const expr = number ? mapped?.expr : mapped;
      if (!expr) continue;
      resolver ||= site.kind !== "text";
      edits.push({
        start: source.start + site.start,
        end: source.start + site.end,
        text: replacement(site, expr),
        file: source.file
      });
    }
  }
  return { edits, resolver };
}

/** The edit that puts the resolver before the first script of the page. */
export function resolverEdit(tags, html) {
  const first = tags.find((tag) => tag.name === "script" && isJavaScript(tag));
  const at = first ? first.start : Math.max(html.search(/<\/head\s*>/i), 0);
  return { start: at, end: at, text: RESOLVER_BLOCK, file: null };
}

/**
 * The page with the resolver in it when its own scripts call it (an authored example writes
 * `__mokunColor("var(--accent)")` itself) and it has none yet.
 */
export function withResolver(html) {
  const { scripts, tags } = scanPage(html);
  const has = scripts.some(
    (s) => s.chrome && s.tag.attrs.some((a) => a.name === RESOLVER_ATTRIBUTE)
  );
  const calls = scripts.some((s) => !s.chrome && s.text.includes(RESOLVER_NAME));
  return calls && !has ? applyEdits(html, [resolverEdit(tags, html)]) : html;
}

const brief = (text) => (text.length > 60 ? `${text.slice(0, 57)}...` : text).replace(/\s+/g, " ");

/** Contract findings for the colors in page scripts: `3: <script> line N: <color>`. */
export function scriptColorFindings(sources) {
  return sources.flatMap((source) =>
    scriptColorSites(source.text)
      .filter((site) => site.kind === "color" || site.kind === "alpha" || site.kind === "text")
      .map(
        (site) =>
          `3: ${source.label} line ${source.firstLine + site.line - 1}: ${brief(site.text.replaceAll("\uFFFF", "${…}"))}`
      )
  );
}
