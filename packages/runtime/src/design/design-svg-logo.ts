/**
 * Whether captured vector markup is inert enough to keep as a logo file. A
 * captured site is untrusted and its SVG may later be inlined into a design
 * page, so the check is an allow-list: every element must be a drawing
 * element, no attribute may be an event handler, references may only point
 * inside the document, and nothing may hide behind character references or
 * markup declarations. Anything else is left out rather than cleaned.
 */

const DRAWING_ELEMENTS: ReadonlySet<string> = new Set([
  "svg",
  "g",
  "defs",
  "symbol",
  "use",
  "title",
  "desc",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "lineargradient",
  "radialgradient",
  "stop",
  "clippath",
  "mask",
  "pattern",
  "filter",
  "feblend",
  "fecolormatrix",
  "fecomposite",
  "feflood",
  "fegaussianblur",
  "feoffset",
  "femerge",
  "femergenode",
  "fedropshadow",
  "metadata"
]);

const REFERENCE_ATTRIBUTES: ReadonlySet<string> = new Set(["href", "xlink:href"]);

const TAG = /<\s*(\/?)\s*([^\s/>]+)([^>]*)>/g;
const ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s>"']+))?/g;

function unquote(value: string): string {
  const first = value[0];
  return (first === '"' || first === "'") && value.endsWith(first) ? value.slice(1, -1) : value;
}

function attributesAreInert(body: string): boolean {
  for (const match of body.matchAll(ATTRIBUTE)) {
    const name = match[1]!.toLowerCase();
    const value = match[2] === undefined ? "" : unquote(match[2]).trim();
    if (name.startsWith("on")) return false;
    if (value.includes("&")) return false;
    if (REFERENCE_ATTRIBUTES.has(name) && !value.startsWith("#")) return false;
    const urls = value.toLowerCase().match(/url\s*\(\s*['"]?\s*[^)'"\s]?/g) ?? [];
    if (urls.some((url) => !url.endsWith("#"))) return false;
  }
  return true;
}

/** True when `markup` is a plain drawing: allow-listed elements, no handlers, only in-document references. */
export function isInertSvgLogo(markup: string): boolean {
  const withoutComments = markup.replace(/<!--[\s\S]*?-->/g, "");
  if (/<!(?!--)|<\?(?!xml\s)/i.test(withoutComments)) return false;
  let sawSvg = false;
  for (const match of withoutComments.matchAll(TAG)) {
    const name = match[2]!.toLowerCase();
    if (name.startsWith("?")) continue;
    if (!DRAWING_ELEMENTS.has(name)) return false;
    if (name === "svg") sawSvg = true;
    if (match[1] === "" && !attributesAreInert(match[3] ?? "")) return false;
  }
  return sawSvg;
}
