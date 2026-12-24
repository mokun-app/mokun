/**
 * Native DOCX reader — sections split at headings (`section=N`), tables as
 * grids (`table=N`, numbered across the document), headers/footers, footnotes
 * and comments marked as such, tracked insertions kept and deletions dropped.
 * Text hidden from a human reader (`w:vanish`) is not surfaced.
 */

import { tableToMarkdown } from "../table-render.js";
import type { DocumentTable, DocumentUnit } from "../types.js";
import {
  attr,
  childElements,
  firstChild,
  localName,
  type XmlElement
} from "../../../utils/xml-lite.js";
import { openZip, type ZipParts } from "../zip-read.js";
import { buildGrid, parsePart } from "./ooxml.js";

interface StyleInfo {
  heading?: number;
}

function readStyles(zip: ZipParts): Map<string, StyleInfo> {
  const styles = new Map<string, StyleInfo>();
  const root = parsePart(zip, "word/styles.xml");
  const list = root ? firstChild(root, "styles") : undefined;
  if (!list) return styles;
  for (const style of childElements(list, "style")) {
    const id = attr(style, "styleId");
    if (!id) continue;
    const name = attr(firstChild(style, "name") ?? style, "val") ?? id;
    // The outline level is the structure; without one, the canonical built-in
    // name — Word stores "heading 1" / "Title" in English in every UI language
    // (only the styleId is localized), so this is a format token, not a word.
    const outline = firstChild(firstChild(style, "pPr") ?? style, "outlineLvl");
    const level =
      outline && attr(outline, "val") !== undefined
        ? Number(attr(outline, "val")) + 1
        : /^heading\s*(\d)$/i.exec(name)?.[1] !== undefined
          ? Number(/(\d)$/.exec(name)![1])
          : /^title$/i.test(name)
            ? 1
            : undefined;
    styles.set(id, level !== undefined && level >= 1 && level <= 9 ? { heading: level } : {});
  }
  return styles;
}

function isHiddenRun(run: XmlElement): boolean {
  const props = firstChild(run, "rPr");
  const vanish = props ? firstChild(props, "vanish") : undefined;
  return Boolean(vanish && attr(vanish, "val") !== "0" && attr(vanish, "val") !== "false");
}

/** Visible text of a paragraph (runs, tabs, breaks, hyperlinks, insertions, fields). */
function paragraphText(paragraph: XmlElement, notes: { footnoteRefs: string[] }): string {
  let text = "";
  const walk = (node: XmlElement) => {
    for (const child of node.children) {
      if (typeof child === "string") continue;
      const name = localName(child.name);
      if (name === "pPr" || name === "rPr" || name === "del" || name === "moveFrom") continue;
      if (name === "r") {
        if (isHiddenRun(child)) continue;
        walk(child);
        continue;
      }
      if (name === "t") text += child.children.filter((c) => typeof c === "string").join("");
      else if (name === "tab") text += "\t";
      else if (name === "br" || name === "cr") text += "\n";
      else if (name === "noBreakHyphen") text += "-";
      else if (name === "footnoteReference" || name === "endnoteReference") {
        const id = attr(child, "id") ?? "?";
        notes.footnoteRefs.push(id);
        text += `[^${id}]`;
      } else if (name === "commentReference") text += `[comment ${attr(child, "id") ?? "?"}]`;
      else walk(child);
    }
  };
  walk(paragraph);
  return text;
}

interface Collector {
  sections: Array<{ title?: string; lines: string[]; tables: DocumentTable[] }>;
  tables: number;
  styles: Map<string, StyleInfo>;
  notes: { footnoteRefs: string[] };
  splitLevel: number;
}

function current(collector: Collector) {
  return collector.sections[collector.sections.length - 1]!;
}

function headingLevel(paragraph: XmlElement, styles: Map<string, StyleInfo>): number | undefined {
  const props = firstChild(paragraph, "pPr");
  if (!props) return undefined;
  const outline = firstChild(props, "outlineLvl");
  if (outline && attr(outline, "val") !== undefined) {
    const level = Number(attr(outline, "val")) + 1;
    if (level >= 1 && level <= 9) return level;
  }
  const styleId = attr(firstChild(props, "pStyle") ?? props, "val");
  return styleId ? styles.get(styleId)?.heading : undefined;
}

function isListItem(paragraph: XmlElement): number | undefined {
  const props = firstChild(paragraph, "pPr");
  const numPr = props ? firstChild(props, "numPr") : undefined;
  if (!numPr) return undefined;
  return Number(attr(firstChild(numPr, "ilvl") ?? numPr, "val") ?? 0) || 0;
}

function cellText(cell: XmlElement, collector: Collector): string {
  const parts: string[] = [];
  for (const child of cell.children) {
    if (typeof child === "string") continue;
    const name = localName(child.name);
    if (name === "p") parts.push(paragraphText(child, collector.notes).trim());
    else if (name === "tbl")
      parts.push(readTableGrid(child, collector).flat().filter(Boolean).join(" · "));
    else if (name === "sdt") {
      const content = firstChild(child, "sdtContent");
      if (content) parts.push(cellText(content, collector));
    }
  }
  return parts.filter(Boolean).join(" ");
}

function readTableGrid(table: XmlElement, collector: Collector): string[][] {
  const rows = childElements(table, "tr").map((row) =>
    childElements(row, "tc").map((cell) => {
      const props = firstChild(cell, "tcPr");
      const span = Number(attr(firstChild(props ?? cell, "gridSpan") ?? cell, "val") ?? 1) || 1;
      const vMerge = props ? firstChild(props, "vMerge") : undefined;
      const continueMerge = Boolean(vMerge && attr(vMerge, "val") !== "restart");
      return { text: cellText(cell, collector), span, continueMerge };
    })
  );
  return buildGrid(rows);
}

function addTable(table: XmlElement, collector: Collector): void {
  const grid = readTableGrid(table, collector).filter((row) => row.some((cell) => cell.trim()));
  if (grid.length === 0) return;
  collector.tables += 1;
  const index = collector.tables;
  const docTable: DocumentTable = {
    index,
    columns: grid[0]!.map((_, i) => String(i + 1)),
    headerRow: 1,
    headers: grid[0]!,
    rows: grid.map((cells, i) => ({ row: i + 1, ref: `table=${index}`, cells }))
  };
  const section = current(collector);
  section.tables.push(docTable);
  section.lines.push("", `[table=${index}]`, tableToMarkdown(docTable), "");
}

function walkBody(container: XmlElement, collector: Collector): void {
  for (const child of container.children) {
    if (typeof child === "string") continue;
    const name = localName(child.name);
    if (name === "p") {
      const text = paragraphText(child, collector.notes).trim();
      const level = headingLevel(child, collector.styles);
      if (level !== undefined && text) {
        if (level <= collector.splitLevel && current(collector).lines.some((l) => l.trim())) {
          collector.sections.push({ title: text, lines: [], tables: [] });
        } else if (!current(collector).title) {
          current(collector).title = text;
        }
        current(collector).lines.push(`${"#".repeat(Math.min(level, 6))} ${text}`);
        continue;
      }
      if (!text) {
        if (current(collector).lines[current(collector).lines.length - 1] !== "") {
          current(collector).lines.push("");
        }
        continue;
      }
      const listLevel = isListItem(child);
      current(collector).lines.push(
        listLevel !== undefined ? `${"  ".repeat(listLevel)}- ${text}` : text
      );
    } else if (name === "tbl") {
      addTable(child, collector);
    } else if (name === "sdt" || name === "customXml" || name === "ins" || name === "smartTag") {
      walkBody(firstChild(child, "sdtContent") ?? child, collector);
    }
  }
}

function noteTexts(zip: ZipParts, part: string, tag: string, collector: Collector): string[] {
  const root = parsePart(zip, part);
  if (!root) return [];
  const out: string[] = [];
  for (const note of childElements(firstChild(root, `${tag}s`) ?? root, tag)) {
    const id = attr(note, "id") ?? "";
    if (Number(id) <= 0 && tag !== "comment") continue; // separators
    const text = childElements(note, "p")
      .map((p) => paragraphText(p, collector.notes).trim())
      .filter(Boolean)
      .join(" ");
    if (!text) continue;
    if (tag === "comment") {
      const author = attr(note, "author");
      out.push(`[comment ${id}${author ? ` by ${author}` : ""}]: ${text}`);
    } else {
      out.push(`[^${id}]: ${text}`);
    }
  }
  return out;
}

function headerFooterTexts(zip: ZipParts, collector: Collector): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const name of zip.names.filter((n) => /^word\/(header|footer)\d*\.xml$/.test(n)).sort()) {
    const root = parsePart(zip, name);
    if (!root) continue;
    const text = childElements(
      firstChild(root, name.includes("header") ? "hdr" : "ftr") ?? root,
      "p"
    )
      .map((p) => paragraphText(p, collector.notes).trim())
      .filter(Boolean)
      .join(" ");
    if (text && !seen.has(text)) {
      seen.add(text);
      out.push(`[${name.includes("header") ? "header" : "footer"}] ${text}`);
    }
  }
  return out;
}

export async function readDocxUnits(filePath: string): Promise<DocumentUnit[]> {
  const zip = await openZip(filePath, (name) => /^word\/[^/]+\.xml$/.test(name));
  const document = parsePart(zip, "word/document.xml");
  const body = document
    ? firstChild(firstChild(document, "document") ?? document, "body")
    : undefined;
  if (!body) throw new Error("word/document.xml has no body");
  const collector: Collector = {
    sections: [{ lines: [], tables: [] }],
    tables: 0,
    styles: readStyles(zip),
    notes: { footnoteRefs: [] },
    // Sections split at heading levels 1–2; deeper headings stay inside.
    splitLevel: 2
  };
  walkBody(body, collector);
  const trailer = [
    ...headerFooterTexts(zip, collector),
    ...noteTexts(zip, "word/footnotes.xml", "footnote", collector),
    ...noteTexts(zip, "word/endnotes.xml", "endnote", collector),
    ...noteTexts(zip, "word/comments.xml", "comment", collector)
  ];
  const sections = collector.sections.filter((s) => s.lines.some((l) => l.trim()));
  const units: DocumentUnit[] = sections.map((section, i) => ({
    kind: "section",
    index: i + 1,
    ...(section.title ? { title: section.title } : {}),
    ref: `section=${i + 1}`,
    text: section.lines
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    ...(section.tables.length ? { tables: section.tables } : {})
  }));
  if (trailer.length > 0) {
    units.push({
      kind: "section",
      index: units.length + 1,
      title: "Headers, footers, notes and comments",
      ref: `section=${units.length + 1}`,
      text: trailer.join("\n")
    });
  }
  return units;
}
