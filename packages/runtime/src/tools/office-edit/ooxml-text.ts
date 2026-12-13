/**
 * Run-aware text replacement in WordprocessingML / DrawingML paragraphs.
 * Office splits visible text into runs
 * at arbitrary points (spell check, formatting, revision ids), so
 * `{{Kunde}}` is often `{{` + `Kun` + `de}}`. A paragraph's text nodes are
 * joined, matched as one string, and rewritten: the replacement lands in the
 * run where the match starts (keeping that run's formatting), the matched rest
 * is cut from the following runs. Tracked replacement (`w:del` / `w:ins`) is
 * offered when a match lies inside one run.
 */

import { escapeXml, unescapeXml } from "./ooxml-package.js";

export type OoxmlTextPrefix = "w" | "a";

interface TextNode {
  /** Absolute offsets of the node's inner text in the paragraph XML. */
  innerStart: number;
  innerEnd: number;
  openTag: string;
  text: string;
}

function textNodes(paragraph: string, prefix: OoxmlTextPrefix): TextNode[] {
  const re = new RegExp(`(<${prefix}:t(?:\\s[^>]*)?>)([\\s\\S]*?)</${prefix}:t>`, "g");
  const nodes: TextNode[] = [];
  for (const match of paragraph.matchAll(re)) {
    const innerStart = match.index + match[1]!.length;
    nodes.push({
      innerStart,
      innerEnd: innerStart + match[2]!.length,
      openTag: match[1]!,
      text: unescapeXml(match[2]!)
    });
  }
  return nodes;
}

function renderNodeText(
  prefix: OoxmlTextPrefix,
  openTag: string,
  text: string
): { open: string; inner: string } {
  let open = openTag;
  if (prefix === "w" && /^\s|\s$/.test(text) && !/xml:space=/.test(open)) {
    open = open.replace(/^<w:t/, '<w:t xml:space="preserve"');
  }
  return { open, inner: escapeXml(text) };
}

/** Replace matches inside one paragraph; returns the new XML and the count. */
function replaceInParagraph(
  paragraph: string,
  prefix: OoxmlTextPrefix,
  find: string,
  replace: string,
  limit: number
): { xml: string; count: number } {
  const nodes = textNodes(paragraph, prefix);
  if (nodes.length === 0) return { xml: paragraph, count: 0 };
  const texts = nodes.map((n) => n.text);
  let count = 0;
  let from = 0;
  while (count < limit) {
    const joined = texts.join("");
    const at = joined.indexOf(find, from);
    if (at < 0) break;
    let offset = 0;
    let startNode = -1;
    let startOff = 0;
    let endNode = -1;
    let endOff = 0;
    const end = at + find.length;
    for (let i = 0; i < texts.length; i++) {
      const len = texts[i]!.length;
      if (startNode < 0 && at < offset + len) {
        startNode = i;
        startOff = at - offset;
      }
      if (startNode >= 0 && end <= offset + len) {
        endNode = i;
        endOff = end - offset;
        break;
      }
      offset += len;
    }
    if (startNode < 0 || endNode < 0) break;
    if (startNode === endNode) {
      const t = texts[startNode]!;
      texts[startNode] = t.slice(0, startOff) + replace + t.slice(endOff);
    } else {
      texts[startNode] = texts[startNode]!.slice(0, startOff) + replace;
      for (let i = startNode + 1; i < endNode; i++) texts[i] = "";
      texts[endNode] = texts[endNode]!.slice(endOff);
    }
    count += 1;
    from = at + replace.length;
  }
  if (count === 0) return { xml: paragraph, count };
  let out = "";
  let cursor = 0;
  nodes.forEach((node, i) => {
    const openStart = node.innerStart - node.openTag.length;
    const rendered = renderNodeText(prefix, node.openTag, texts[i]!);
    out += paragraph.slice(cursor, openStart) + rendered.open + rendered.inner;
    cursor = node.innerEnd;
  });
  out += paragraph.slice(cursor);
  return { xml: out, count };
}

function paragraphRe(prefix: OoxmlTextPrefix): RegExp {
  return new RegExp(`<${prefix}:p\\b[^>]*>[\\s\\S]*?</${prefix}:p>`, "g");
}

/** Every paragraph of a part: its XML (for run-level facts like footnote references) and its plain text. */
export function paragraphParts(
  xml: string,
  prefix: OoxmlTextPrefix
): Array<{ xml: string; text: string }> {
  return [...xml.matchAll(paragraphRe(prefix))].map((m) => ({
    xml: m[0],
    text: textNodes(m[0], prefix)
      .map((n) => n.text)
      .join("")
  }));
}

/** Plain text of every paragraph (for "not found" hints and checks). */
export function paragraphTexts(xml: string, prefix: OoxmlTextPrefix): string[] {
  return paragraphParts(xml, prefix).map((part) => part.text);
}

/** Replace `find` across a part (first match, or all). */
export function replaceText(
  xml: string,
  prefix: OoxmlTextPrefix,
  find: string,
  replace: string,
  options: { all: boolean }
): { xml: string; count: number } {
  let remaining = options.all ? Number.POSITIVE_INFINITY : 1;
  let total = 0;
  const out = xml.replace(paragraphRe(prefix), (paragraph) => {
    if (remaining <= 0) return paragraph;
    const result = replaceInParagraph(paragraph, prefix, find, replace, remaining);
    remaining -= result.count;
    total += result.count;
    return result.xml;
  });
  return { xml: out, count: total };
}

const RUN_START_RE = /<w:r(?=[\s>])/g;

/**
 * Insert `runs` (whole `<w:r>` elements) right after the first `find` in one
 * Word paragraph. The run where the match ends is split there; both halves
 * keep its attributes and formatting. Null when the paragraph's text does not
 * contain `find`.
 */
export function insertRunsAfterTextDocx(
  paragraph: string,
  find: string,
  runs: string
): string | null {
  const nodes = textNodes(paragraph, "w");
  const at = find
    ? nodes
        .map((n) => n.text)
        .join("")
        .indexOf(find)
    : -1;
  if (at < 0) return null;
  const end = at + find.length;
  let offset = 0;
  let node = nodes[0]!;
  for (const candidate of nodes) {
    node = candidate;
    if (end <= offset + candidate.text.length) break;
    offset += candidate.text.length;
  }
  const cutAt = end - offset;
  const nodeStart = node.innerStart - node.openTag.length;
  const runStart = [...paragraph.slice(0, nodeStart).matchAll(RUN_START_RE)].pop()?.index;
  const runClose = paragraph.indexOf("</w:r>", node.innerEnd);
  if (runStart === undefined || runClose < 0) return null;
  const head = /^<w:r\b[^>]*>\s*(?:<w:rPr\/>|<w:rPr>[\s\S]*?<\/w:rPr>)?/.exec(
    paragraph.slice(runStart, nodeStart)
  )![0];
  const piece = (text: string) => {
    const rendered = renderNodeText("w", node.openTag, text);
    return text ? `${rendered.open}${rendered.inner}</w:t>` : "";
  };
  const before = paragraph.slice(runStart, nodeStart) + piece(node.text.slice(0, cutAt));
  const after =
    piece(node.text.slice(cutAt)) + paragraph.slice(node.innerEnd + "</w:t>".length, runClose);
  return (
    paragraph.slice(0, runStart) +
    (before.length > head.length ? `${before}</w:r>` : "") +
    runs +
    (after.trim() ? `${head}${after}</w:r>` : "") +
    paragraph.slice(runClose + "</w:r>".length)
  );
}

export interface TrackedChangeContext {
  author: string;
  date: string;
  nextId: () => number;
}

/**
 * Tracked replacement (Word only): the run holding the match is split into
 * before / `w:del` / `w:ins` / after with the run's own formatting. Matches
 * spanning several runs are counted in `crossRun` and left untouched.
 */
export function trackedReplaceDocx(
  xml: string,
  find: string,
  replace: string,
  options: { all: boolean },
  ctx: TrackedChangeContext
): { xml: string; count: number; crossRun: number } {
  let remaining = options.all ? Number.POSITIVE_INFINITY : 1;
  let count = 0;
  let crossRun = 0;
  const attrs = () =>
    `w:id="${ctx.nextId()}" w:author="${escapeXml(ctx.author)}" w:date="${ctx.date}"`;
  const out = xml.replace(paragraphRe("w"), (paragraph) => {
    if (remaining <= 0) return paragraph;
    const joined = textNodes(paragraph, "w")
      .map((n) => n.text)
      .join("");
    let inParagraph = 0;
    for (let at = joined.indexOf(find); at >= 0; at = joined.indexOf(find, at + find.length))
      inParagraph += 1;
    let replacedHere = 0;
    const next = paragraph.replace(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g, (run) => {
      if (remaining <= 0) return run;
      const tNodes = [...run.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)];
      if (tNodes.length !== 1) return run;
      const text = unescapeXml(tNodes[0]![1]!);
      const at = text.indexOf(find);
      if (at < 0) return run;
      const rPr = /<w:rPr>[\s\S]*?<\/w:rPr>/.exec(run)?.[0] ?? "";
      const piece = (value: string) => {
        const rendered = renderNodeText("w", "<w:t>", value);
        return `<w:r>${rPr}${rendered.open}${rendered.inner}</w:t></w:r>`;
      };
      const before = text.slice(0, at);
      const after = text.slice(at + find.length);
      remaining -= 1;
      count += 1;
      replacedHere += 1;
      return [
        before ? piece(before) : "",
        `<w:del ${attrs()}><w:r>${rPr}<w:delText xml:space="preserve">${escapeXml(find)}</w:delText></w:r></w:del>`,
        replace ? `<w:ins ${attrs()}>${piece(replace)}</w:ins>` : "",
        after ? piece(after) : ""
      ].join("");
    });
    crossRun += Math.max(0, inParagraph - replacedHere);
    return next;
  });
  return { xml: out, count, crossRun };
}
