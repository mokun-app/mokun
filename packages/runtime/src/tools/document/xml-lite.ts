/**
 * Minimal, dependency-free XML → tree parser for the OOXML parts the document
 * plane reads (word/document.xml, ppt/slides/*.xml, ppt/charts/*.xml, …).
 * OOXML is machine-written, well-formed XML; this handles elements,
 * attributes (quoted, may contain `>`), text, CDATA, comments, PIs and the
 * five predefined + numeric entities. Namespaces are kept as prefixes —
 * helpers match on the LOCAL name so `w:t` / `a:t` / `t` all work.
 */

export interface XmlElement {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

export type XmlNode = XmlElement | string;

const TOKEN_RE =
  /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const ATTR_RE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Code points XML 1.0 forbids even as character references: C0 controls, lone surrogates, U+FFFE/F. */
const XML_FORBIDDEN =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** Vertical tab and form feed part lines where text is copied from: they stay a break. */
const XML_FORBIDDEN_BREAKS = /[\u000B\u000C]/g;

/** `text` as XML can carry it, with how many code points went and how many became a line break. */
export function toXmlText(text: string): { text: string; removed: number; breaks: number } {
  let breaks = 0;
  let removed = 0;
  const clean = text
    .replace(XML_FORBIDDEN_BREAKS, () => {
      breaks += 1;
      return "\n";
    })
    .replace(XML_FORBIDDEN, () => {
      removed += 1;
      return "";
    });
  return { text: clean, removed, breaks };
}

/**
 * Text as XML / HTML text content or a double-quoted attribute value. Forbidden
 * code points do not pass: one of them makes Office reject the whole file.
 */
export function escapeXml(text: string): string {
  return toXmlText(text)
    .text.replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function decodeXmlEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity: string) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    const code =
      entity[1] === "x"
        ? Number.parseInt(entity.slice(2), 16)
        : Number.parseInt(entity.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });
}

/** Parse a document; returns a synthetic `#document` root. Never throws on stray close tags. */
export function parseXml(xml: string): XmlElement {
  const root: XmlElement = { name: "#document", attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(xml)) !== null) {
    const top = stack[stack.length - 1]!;
    const [, cdata, closeName, openName, rawAttrs, selfClose, text] = match;
    if (cdata !== undefined) {
      top.children.push(cdata);
    } else if (closeName !== undefined) {
      // Pop to the matching element (tolerates unbalanced input).
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i]!.name === closeName) {
          stack.length = i;
          break;
        }
      }
    } else if (openName !== undefined) {
      const attrs: Record<string, string> = {};
      if (rawAttrs) {
        ATTR_RE.lastIndex = 0;
        let attr: RegExpExecArray | null;
        while ((attr = ATTR_RE.exec(rawAttrs)) !== null) {
          attrs[attr[1]!] = decodeXmlEntities(attr[2] ?? attr[3] ?? "");
        }
      }
      const element: XmlElement = { name: openName, attrs, children: [] };
      top.children.push(element);
      if (!selfClose) stack.push(element);
    } else if (text !== undefined) {
      top.children.push(decodeXmlEntities(text));
    }
  }
  return root;
}

export function localName(name: string): string {
  const colon = name.indexOf(":");
  return colon >= 0 ? name.slice(colon + 1) : name;
}

export function isElement(node: XmlNode): node is XmlElement {
  return typeof node !== "string";
}

/** Attribute by local name (`w:val` / `val`). */
export function attr(element: XmlElement, name: string): string | undefined {
  if (name in element.attrs) return element.attrs[name];
  for (const [key, value] of Object.entries(element.attrs)) {
    if (localName(key) === name) return value;
  }
  return undefined;
}

export function childElements(element: XmlElement, local?: string): XmlElement[] {
  const out: XmlElement[] = [];
  for (const child of element.children) {
    if (isElement(child) && (!local || localName(child.name) === local)) out.push(child);
  }
  return out;
}

export function firstChild(element: XmlElement, local: string): XmlElement | undefined {
  for (const child of element.children) {
    if (isElement(child) && localName(child.name) === local) return child;
  }
  return undefined;
}

/** Depth-first descendants with the local name (does not descend into matches). */
export function findAll(element: XmlElement, local: string, out: XmlElement[] = []): XmlElement[] {
  for (const child of element.children) {
    if (!isElement(child)) continue;
    if (localName(child.name) === local) out.push(child);
    else findAll(child, local, out);
  }
  return out;
}

/** Depth-first descendants with the local name, including nested matches. */
export function findAllDeep(
  element: XmlElement,
  local: string,
  out: XmlElement[] = []
): XmlElement[] {
  for (const child of element.children) {
    if (!isElement(child)) continue;
    if (localName(child.name) === local) out.push(child);
    findAllDeep(child, local, out);
  }
  return out;
}

export function findFirst(element: XmlElement, local: string): XmlElement | undefined {
  for (const child of element.children) {
    if (!isElement(child)) continue;
    if (localName(child.name) === local) return child;
    const nested = findFirst(child, local);
    if (nested) return nested;
  }
  return undefined;
}

/** Concatenated text of every `<…:t>` (or `textTag`) descendant. */
export function collectText(element: XmlElement, textTag = "t"): string {
  const parts: string[] = [];
  const walk = (node: XmlElement) => {
    for (const child of node.children) {
      if (!isElement(child)) continue;
      if (localName(child.name) === textTag) {
        parts.push(child.children.filter((c): c is string => typeof c === "string").join(""));
      } else {
        walk(child);
      }
    }
  };
  walk(element);
  return parts.join("");
}

export interface SlideListEntry {
  /** The slide's numeric id (`id`). */
  id: string;
  /** The relationship id naming its part (`r:id`, whatever prefix binds the relationships namespace). */
  rId: string;
}

/**
 * The slides a parsed `presentation.xml` lists, in list order: each `sldId`
 * whether it is written self-closing or as an open/close pair. The section
 * list's own `sldId` references are not part of it.
 */
export function slideListEntries(document: XmlElement): SlideListEntry[] {
  const presentation = firstChild(document, "presentation");
  const list = presentation && firstChild(presentation, "sldIdLst");
  if (!list) return [];
  return childElements(list, "sldId").map((slide) => {
    const rKey = Object.keys(slide.attrs).find((key) => key !== "id" && localName(key) === "id");
    return { id: slide.attrs.id ?? "", rId: rKey ? slide.attrs[rKey]! : "" };
  });
}

/** Raw text children of one element (e.g. `<c:v>12</c:v>`). */
export function ownText(element: XmlElement | undefined): string {
  if (!element) return "";
  return element.children.filter((c): c is string => typeof c === "string").join("");
}
