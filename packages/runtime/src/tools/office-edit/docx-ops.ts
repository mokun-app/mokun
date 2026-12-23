/**
 * Word edit ops on the package — surgical
 * WordprocessingML edits; nothing is re-rendered, so styles, numbering,
 * headers, images and fields the op does not touch stay exactly as they were.
 */

import type { FormulaTextCell } from "../office-table-normalize.js";
import { createFootnotes, droppedLabelsNote } from "./docx-footnote-ops.js";
import {
  docxHeadingOutline,
  sectionInsertPoint,
  type DocxParagraphFormat
} from "./docx-section-ops.js";
import { escapeXml, type OoxmlPackage } from "./ooxml-package.js";
import { missHint, type TextPart } from "./nearest-text.js";
import { paragraphTexts, replaceText, trackedReplaceDocx } from "./ooxml-text.js";

import { truncate } from "../../utils/text-utils.js";
const DOCUMENT = "word/document.xml";
const COMMENTS = "word/comments.xml";
const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

export type OpOutcome =
  { ok: true; summary: string; formulaText?: FormulaTextCell[] } | { ok: false; reason: string };

/** Body, headers and footers — where visible text lives. */
function textParts(pkg: OoxmlPackage): string[] {
  return pkg.names().filter((n) => n === DOCUMENT || /^word\/(header|footer)\d*\.xml$/.test(n));
}

/** Paragraphs the ops search, numbered per part so a hint names where the model finds the text. */
function paragraphParts(pkg: OoxmlPackage, parts: string[]): TextPart[] {
  return parts.flatMap((part) =>
    paragraphTexts(pkg.text(part) ?? "", "w").map((text, i) => ({
      label: `${part === DOCUMENT ? "" : `${part.replace(/^word\//, "")} `}paragraph ${i + 1}`,
      group: part,
      text
    }))
  );
}

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

function maxRevisionId(pkg: OoxmlPackage): number {
  let max = 0;
  for (const part of textParts(pkg)) {
    for (const m of (pkg.text(part) ?? "").matchAll(/<w:(?:ins|del)\b[^>]*w:id="(\d+)"/g))
      max = Math.max(max, Number(m[1]));
  }
  return max;
}

export function docxReplaceText(
  pkg: OoxmlPackage,
  op: { find: string; replace: string; all: boolean; track: boolean; author: string }
): OpOutcome {
  if (!op.find) return { ok: false, reason: "find is empty" };
  let count = 0;
  let crossRun = 0;
  let id = maxRevisionId(pkg);
  for (const part of textParts(pkg)) {
    const xml = pkg.text(part) ?? "";
    const result = op.track
      ? trackedReplaceDocx(
          xml,
          op.find,
          op.replace,
          { all: op.all },
          { author: op.author, date: nowIso(), nextId: () => (id += 1) }
        )
      : { ...replaceText(xml, "w", op.find, op.replace, { all: op.all }), crossRun: 0 };
    if (result.count > 0) pkg.setText(part, result.xml);
    count += result.count;
    crossRun += result.crossRun;
    if (!op.all && count > 0) break;
  }
  if (count === 0) {
    // The read view writes a real footnote reference as "[^5]"; copied into find it can never match, and a retry
    // with the marker would double the note.
    const marker = /\[\^(-?\d+)\]/.exec(op.find);
    // The read view shows a heading as "# Title"; the file holds a styled paragraph without the marker.
    const headingMarker = /(?:^|\n)\s{0,3}#{1,6}\s+\S/.test(op.find);
    return {
      ok: false,
      reason: crossRun
        ? `"${op.find}" spans differently formatted text; tracked changes need it inside one run — replace without track, or pick a shorter phrase`
        : marker
          ? `"${op.find}" not found — "${marker[0]}" is how the read view shows a real Word footnote, not text in the file: find the words around it (the footnote stays; set_footnote {note:${marker[1]}, text} changes the note)`
          : headingMarker
            ? `"${op.find}" not found — "#" is how the read view shows a heading, not text in the file: find the words without it. Headings: ${docxHeadingOutline(pkg)}. To remove a whole section use delete_section {heading}`
            : `"${op.find}" not found${missHint(paragraphParts(pkg, textParts(pkg)), op.find)}`
    };
  }
  return {
    ok: true,
    summary: `replaced ${count}× "${op.find}" → "${op.replace}"${op.track ? " (tracked)" : ""}`
  };
}

/** `{{key}}` / `{{ key }}` text and content controls tagged or titled `key`. */
export function docxFillPlaceholders(pkg: OoxmlPackage, values: Record<string, string>): OpOutcome {
  const filled: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    let hits = 0;
    for (const part of textParts(pkg)) {
      let xml = pkg.text(part) ?? "";
      for (const token of [`{{${key}}}`, `{{ ${key} }}`]) {
        const result = replaceText(xml, "w", token, value, { all: true });
        xml = result.xml;
        hits += result.count;
      }
      // Content controls: <w:sdt> with <w:tag w:val="key"/> or <w:alias w:val="key"/>.
      xml = xml.replace(/<w:sdt>([\s\S]*?)<\/w:sdt>/g, (sdt, inner: string) => {
        const pr = /<w:sdtPr>[\s\S]*?<\/w:sdtPr>/.exec(inner)?.[0] ?? "";
        if (
          !new RegExp(
            `<w:(?:tag|alias) w:val="${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`
          ).test(pr)
        )
          return sdt;
        let first = true;
        hits += 1;
        return sdt.replace(
          /(<w:sdtContent>)([\s\S]*?)(<\/w:sdtContent>)/,
          (_m, open: string, content: string, close: string) =>
            open +
            content
              .replace(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g, () => {
                const text = first ? escapeXml(value) : "";
                first = false;
                return `<w:t xml:space="preserve">${text}</w:t>`;
              })
              .replace(/<w:showingPlcHdr\/>/g, "") +
            close
        );
      });
      if (xml !== pkg.text(part)) pkg.setText(part, xml);
    }
    if (hits > 0) filled.push(`${key} (${hits}×)`);
  }
  const missing = Object.keys(values).filter(
    (key) => !filled.some((f) => f.startsWith(`${key} (`))
  );
  if (filled.length === 0)
    return {
      ok: false,
      reason: `no placeholder found for ${missing.join(", ")} (looked for {{key}} and content controls)`
    };
  return {
    ok: true,
    summary: `filled ${filled.join(", ")}${missing.length ? `; not found: ${missing.join(", ")}` : ""}`
  };
}

function paragraphXml(
  text: string,
  style?: string,
  trailingRuns = "",
  format?: DocxParagraphFormat
): string {
  const pPr = format ? format.pPr : style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : "";
  return `<w:p>${pPr}<w:r>${format?.rPr ?? ""}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r>${trailingRuns}</w:p>`;
}

/** An appended paragraph: its text and the Word footnotes at its end (the create_document paragraph shape). */
export interface DocxParagraphInput {
  text: string;
  footnotes: string[];
}

function insertBeforeBodyEnd(xml: string, fragment: string): string {
  // Before the body's own sectPr (the last one), else before </w:body>.
  const bodyEnd = xml.lastIndexOf("</w:body>");
  const sect = xml.lastIndexOf("<w:sectPr", bodyEnd);
  const at = sect > xml.lastIndexOf("</w:p>", bodyEnd) ? sect : bodyEnd;
  return xml.slice(0, at) + fragment + xml.slice(at);
}

/**
 * A heading with paragraphs and bullets, at the body's end — or, with
 * `after`, behind that heading's whole section, formatted like it: the new
 * heading copies the anchor heading, paragraphs the section's last body
 * paragraph. An explicit `level` picks the HeadingN style instead.
 */
export function docxAppendSection(
  pkg: OoxmlPackage,
  op: {
    heading?: string;
    level?: number;
    after?: string;
    paragraphs: ReadonlyArray<string | DocxParagraphInput>;
    bullets: string[];
  }
): OpOutcome {
  const xml = pkg.text(DOCUMENT);
  if (!xml) return { ok: false, reason: "word/document.xml missing" };
  if (!op.heading && op.paragraphs.length + op.bullets.length === 0)
    return { ok: false, reason: "append_section needs heading, paragraphs or bullets" };
  const point = op.after ? sectionInsertPoint(pkg, { heading: op.after }) : undefined;
  if (point && "reason" in point) return { ok: false, reason: point.reason };
  const headingFormat = point && op.level === undefined ? point.headingFormat : undefined;
  const paragraphs: DocxParagraphInput[] = op.paragraphs.map((p) =>
    typeof p === "string" ? { text: p, footnotes: [] } : p
  );
  const notes = paragraphs.flatMap((p) => p.footnotes);
  const created = notes.length
    ? createFootnotes(pkg, notes)
    : { ids: [], references: [], labels: [] };
  let next = 0;
  const parts = [
    ...(op.heading
      ? [
          paragraphXml(
            op.heading,
            `Heading${Math.min(3, Math.max(1, op.level ?? 1))}`,
            "",
            headingFormat
          )
        ]
      : []),
    ...paragraphs.map((p) =>
      paragraphXml(
        p.text,
        undefined,
        p.footnotes.map(() => created.references[next++]!).join(""),
        point?.bodyFormat
      )
    ),
    ...op.bullets.map(
      (b) =>
        `<w:p><w:pPr><w:ind w:left="360" w:hanging="220"/></w:pPr><w:r><w:t xml:space="preserve">• ${escapeXml(b)}</w:t></w:r></w:p>`
    )
  ];
  const fragment = parts.join("");
  pkg.setText(
    DOCUMENT,
    point
      ? xml.slice(0, point.offset) + fragment + xml.slice(point.offset)
      : insertBeforeBodyEnd(xml, fragment)
  );
  const footnotes = created.ids.length
    ? ` with footnote(s) ${created.ids.map((id) => `[^${id}]`).join(", ")}${droppedLabelsNote(created.labels)}`
    : "";
  return {
    ok: true,
    summary: `${point ? "inserted" : "appended"} ${op.heading ? `"${op.heading}" + ` : ""}${op.paragraphs.length + op.bullets.length} paragraph(s)${point ? ` after the section "${point.heading.text}"` : ""}${footnotes}`
  };
}

function tableXml(columns: string[], rows: string[][]): string {
  const width = Math.floor(9000 / Math.max(1, columns.length));
  const border =
    '<w:top w:val="single" w:sz="4" w:color="C9D2DE"/><w:left w:val="single" w:sz="4" w:color="C9D2DE"/><w:bottom w:val="single" w:sz="4" w:color="C9D2DE"/><w:right w:val="single" w:sz="4" w:color="C9D2DE"/><w:insideH w:val="single" w:sz="4" w:color="C9D2DE"/><w:insideV w:val="single" w:sz="4" w:color="C9D2DE"/>';
  const cell = (text: string, header: boolean) =>
    `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${header ? '<w:shd w:val="clear" w:color="auto" w:fill="1F3864"/>' : ""}</w:tcPr><w:p><w:r>${
      header ? '<w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr>' : ""
    }<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p></w:tc>`;
  return [
    `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${border}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>`,
    `<w:tblGrid>${columns.map(() => `<w:gridCol w:w="${width}"/>`).join("")}</w:tblGrid>`,
    `<w:tr>${columns.map((c) => cell(c, true)).join("")}</w:tr>`,
    ...rows.map(
      (row) => `<w:tr>${columns.map((_, i) => cell(row[i] ?? "", false)).join("")}</w:tr>`
    ),
    "</w:tbl>"
  ].join("");
}

export function docxInsertTableAfter(
  pkg: OoxmlPackage,
  op: { after: string; columns: string[]; rows: string[][] }
): OpOutcome {
  const xml = pkg.text(DOCUMENT);
  if (!xml) return { ok: false, reason: "word/document.xml missing" };
  if (op.columns.length === 0) return { ok: false, reason: "insert_table_after needs columns" };
  let done = false;
  const next = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (paragraph, at: number) => {
    if (done || !paragraphTexts(paragraph, "w").join("").includes(op.after)) return paragraph;
    done = true;
    // A table cell must end with a paragraph, also through a content control that closes it.
    const endsCell = /^\s*(?:<\/w:sdtContent>\s*<\/w:sdt>\s*)*<\/w:tc>/.test(
      xml.slice(at + paragraph.length)
    );
    return paragraph + tableXml(op.columns, op.rows) + (endsCell ? "<w:p/>" : "");
  });
  if (!done)
    return {
      ok: false,
      reason: `no paragraph contains "${op.after}"${missHint(paragraphParts(pkg, [DOCUMENT]), op.after)}`
    };
  pkg.setText(DOCUMENT, next);
  return {
    ok: true,
    summary: `table (${op.columns.length}×${op.rows.length}) inserted after "${op.after}"`
  };
}

export function docxAddComment(
  pkg: OoxmlPackage,
  op: { on: string; text: string; author: string }
): OpOutcome {
  // An empty phrase is in every paragraph: it would comment the first one.
  if (!op.on.trim()) {
    return {
      ok: false,
      reason: "add_comment needs on (the phrase in the text the comment belongs to)"
    };
  }
  if (!op.text.trim()) return { ok: false, reason: "add_comment needs text (the comment itself)" };
  const xml = pkg.text(DOCUMENT);
  if (!xml) return { ok: false, reason: "word/document.xml missing" };
  let comments = pkg.text(COMMENTS);
  if (!comments) {
    comments = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:comments xmlns:w="${W_NS}"></w:comments>`;
    pkg.addRelationship(
      DOCUMENT,
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments",
      "comments.xml"
    );
    pkg.ensureOverride(
      COMMENTS,
      "application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"
    );
  }
  // An empty comments part may be self-closing (`<w:comments … />`).
  comments = comments.replace(/<w:comments\b([^>]*?)\s*\/>/, "<w:comments$1></w:comments>");
  const id =
    Math.max(
      -1,
      ...[...comments.matchAll(/<w:comment\b[^>]*w:id="(\d+)"/g)].map((m) => Number(m[1]))
    ) + 1;
  let done = false;
  const next = xml.replace(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/g, (paragraph) => {
    if (done || !paragraphTexts(paragraph, "w").join("").includes(op.on)) return paragraph;
    done = true;
    // The comment anchors the paragraph that contains the phrase.
    const firstRun = paragraph.search(/<w:r\b/);
    const close = paragraph.lastIndexOf("</w:p>");
    const start = firstRun >= 0 ? firstRun : close;
    return (
      paragraph.slice(0, start) +
      `<w:commentRangeStart w:id="${id}"/>` +
      paragraph.slice(start, close) +
      `<w:commentRangeEnd w:id="${id}"/><w:r><w:commentReference w:id="${id}"/></w:r>` +
      paragraph.slice(close)
    );
  });
  if (!done)
    return {
      ok: false,
      reason: `no paragraph contains "${op.on}"${missHint(paragraphParts(pkg, [DOCUMENT]), op.on)}`
    };
  const initials =
    op.author
      .split(/\s+/)
      .map((w) => w[0] ?? "")
      .join("")
      .slice(0, 3) || "C";
  pkg.setText(
    COMMENTS,
    // A replacer function: model text is never read as a `$&` / `$'` pattern.
    comments.replace(
      "</w:comments>",
      () =>
        `<w:comment w:id="${id}" w:author="${escapeXml(op.author)}" w:date="${nowIso()}" w:initials="${escapeXml(initials)}"><w:p><w:r><w:t xml:space="preserve">${escapeXml(op.text)}</w:t></w:r></w:p></w:comment></w:comments>`
    )
  );
  pkg.setText(DOCUMENT, next);
  return { ok: true, summary: `comment on "${op.on}": ${truncate(op.text, 60, "")}` };
}
