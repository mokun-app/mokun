/**
 * Whether captured vector markup is inert enough to keep as a logo file. A
 * captured site is untrusted and its SVG may later be inlined into a design
 * page, so the check is an allow-list: every element must be a drawing
 * element, no attribute may be an event handler, references may only point
 * inside the document, and nothing may hide behind character references or
 * markup declarations. Markup is read piece by piece, and every `<` and `>` must
 * belong to a piece that XML and HTML parsers delimit alike; otherwise this check
 * and the browser would see different elements. Anything else is left out rather
 * than cleaned.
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

/**
 * A comment (no `--` inside: HTML also ends one at `<!-->` and `--!>`), the XML
 * declaration, or a tag whose quoted values hold no angle bracket.
 */
const PIECE =
  /<!--(?!-?>)(?:(?!--)[\s\S])*-->|<\?xml\s[^<>]*>|<\s*(\/?)\s*([^\s/<>"'!?]+)((?:[^<>"']|"[^"<>]*"|'[^'<>]*')*)>/iy;
/** Only the white space HTML knows may stand around `=`: after a no-break space, `"` is part of an unquoted value. */
const ATTRIBUTE = /([^\s=/>"']+)(?:[\t\n\f\r ]*=[\t\n\f\r ]*("[^"]*"|'[^']*'|[^\s>"']+))?/g;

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
  let sawSvg = false;
  for (let at = 0; ; at = PIECE.lastIndex) {
    const next = markup.indexOf("<", at);
    if (markup.slice(at, next < 0 ? undefined : next).includes(">")) return false;
    if (next < 0) return sawSvg;
    PIECE.lastIndex = next;
    const piece = PIECE.exec(markup);
    if (!piece) return false;
    const name = piece[2]?.toLowerCase();
    if (name === undefined) continue;
    if (!DRAWING_ELEMENTS.has(name)) return false;
    if (name === "svg") sawSvg = true;
    if (piece[1] === "" && !attributesAreInert(piece[3] ?? "")) return false;
  }
}
