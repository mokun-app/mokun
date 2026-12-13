/**
 * The style-carrying parts of an HTML page: `<style>` blocks (with their text range) and every
 * tag's attributes (with the range of each value). Comments, `<script>` and the other raw-text
 * elements are skipped, so nothing inside them is read as markup or CSS.
 */

export const CHROME_ATTRIBUTE = "data-mokun-chrome";

/** The attribute of the `<style>` the stager inlines for a Tailwind port (`stage-design-pack.mjs`). */
export const PORT_ATTRIBUTE = "data-tailwind-port";

const PAINT_ATTRIBUTES = new Set([
  "fill",
  "stroke",
  "stop-color",
  "flood-color",
  "lighting-color",
  "color"
]);
const TIMING_ELEMENTS = new Set(["animate", "animatemotion", "animatetransform", "set"]);

/**
 * The attributes of a tag that carry style: `style`, `font-family`, and the SVG presentation
 * attributes that paint (not on the animation elements, where `fill` is a timing value).
 */
export const styleAttributes = (tag) =>
  tag.attrs.filter(
    (attr) =>
      attr.name === "style" ||
      attr.name === "font-family" ||
      (PAINT_ATTRIBUTES.has(attr.name) && !TIMING_ELEMENTS.has(tag.name))
  );

const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);

function readAttributes(html, from) {
  const attrs = [];
  let i = from;
  for (;;) {
    while (i < html.length && /[\s/]/.test(html[i])) i++;
    if (i >= html.length || html[i] === ">") return { attrs, end: i + 1 };
    const start = i;
    const nameEnd = /[\s=/>]/.exec(html.slice(i, i + 200))?.index ?? 1;
    const name = html.slice(i, i + Math.max(nameEnd, 1)).toLowerCase();
    i += Math.max(nameEnd, 1);
    while (/\s/.test(html[i] ?? "")) i++;
    if (html[i] !== "=") {
      attrs.push({ name, value: "", start, end: i, valueStart: i, valueEnd: i });
      continue;
    }
    i++;
    while (/\s/.test(html[i] ?? "")) i++;
    const quote = html[i] === '"' || html[i] === "'" ? html[i] : "";
    const valueStart = i + (quote ? 1 : 0);
    let valueEnd = valueStart;
    while (
      valueEnd < html.length &&
      (quote ? html[valueEnd] !== quote : !/[\s>]/.test(html[valueEnd]))
    ) {
      valueEnd++;
    }
    i = valueEnd + (quote ? 1 : 0);
    attrs.push({
      name,
      value: html.slice(valueStart, valueEnd),
      start,
      end: i,
      valueStart,
      valueEnd
    });
  }
}

/**
 * `{ tags: [{ name, start, end, attrs, chrome }], styles: [{ start, end, text, chrome, tag }],
 * scripts: [...] }` in document order; `start`/`end` of a style or script are its text range,
 * `chrome` is set when the tag carries `data-mokun-chrome`.
 */
export function scanPage(html) {
  const tags = [];
  const styles = [];
  const scripts = [];
  for (let i = html.indexOf("<"); i >= 0 && i < html.length; i = html.indexOf("<", i)) {
    if (html.startsWith("<!--", i)) {
      const close = html.indexOf("-->", i + 4);
      i = close < 0 ? html.length : close + 3;
      continue;
    }
    const open = /^<([A-Za-z][\w:-]*)/.exec(html.slice(i, i + 64));
    if (!open) {
      i += 1;
      continue;
    }
    const name = open[1].toLowerCase();
    const { attrs, end } = readAttributes(html, i + open[0].length);
    const tag = {
      name,
      start: i,
      end,
      attrs,
      chrome: attrs.some((a) => a.name === CHROME_ATTRIBUTE)
    };
    tags.push(tag);
    i = end;
    if (!RAW_TEXT.has(name)) continue;
    const close = html.toLowerCase().indexOf(`</${name}`, end);
    const textEnd = close < 0 ? html.length : close;
    if (name === "script")
      scripts.push({
        start: end,
        end: textEnd,
        text: html.slice(end, textEnd),
        chrome: tag.chrome,
        tag
      });
    if (name === "style")
      styles.push({
        start: end,
        end: textEnd,
        text: html.slice(end, textEnd),
        chrome: tag.chrome,
        tag
      });
    i = textEnd;
  }
  return { tags, styles, scripts };
}

/**
 * The stylesheets a page links from its own folder, `[{ tag, href }]` in document order: a
 * `<link rel="stylesheet" href="assets/styles.css">` with a relative path that stays inside the
 * folder (no scheme, no leading slash, no `..`); the query and fragment are cut.
 */
export function localStylesheets(tags) {
  const out = [];
  for (const tag of tags) {
    if (tag.name !== "link") continue;
    const attr = (name) => tag.attrs.find((a) => a.name === name)?.value;
    const href = (attr("href") ?? "").split(/[?#]/)[0].trim();
    const local =
      href !== "" && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(href) && !href.split("/").includes("..");
    if (/(?:^|\s)stylesheet(?:\s|$)/i.test(attr("rel") ?? "") && local) out.push({ tag, href });
  }
  return out;
}

const JAVASCRIPT_TYPES = new Set([
  "",
  "module",
  "text/javascript",
  "application/javascript",
  "text/ecmascript",
  "application/ecmascript"
]);

/** Whether a `<script>` tag carries JavaScript (not JSON data, an import map or a template). */
export const isJavaScript = (tag) =>
  JAVASCRIPT_TYPES.has(
    (tag.attrs.find((a) => a.name === "type")?.value ?? "").trim().toLowerCase()
  );

/**
 * The scripts a page loads from its own folder, `[{ tag, src }]` in document order, under the
 * rules of `localStylesheets` (a relative path that stays inside the folder).
 */
export function localScripts(tags) {
  const out = [];
  for (const tag of tags) {
    const src = (tag.attrs.find((a) => a.name === "src")?.value ?? "").split(/[?#]/)[0].trim();
    const local =
      src !== "" && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(src) && !src.split("/").includes("..");
    if (tag.name === "script" && isJavaScript(tag) && local) out.push({ tag, src });
  }
  return out;
}
