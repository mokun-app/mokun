/**
 * DOCX text parts: runs, paragraphs, headings, quotes, lists, code, footnotes,
 * the table of contents and header/footer paragraphs. Each renderer returns
 * the Word elements of one block part; `document-writer-docx.ts` assembles them.
 */

import type { DocumentBlock, DocumentTextRun } from "./document-writer-types.js";
import { resolveTheme } from "./document-writer-theme.js";
import { docxTocField } from "./docx-toc-field.js";
import type { DocxTocPlan } from "./docx-toc-plan.js";

export type DocxModule = typeof import("docx");
export type DocxTheme = ReturnType<typeof resolveTheme>;
type DocxParagraph = import("docx").Paragraph;
type DocxBody = Array<
  | import("docx").TextRun
  | import("docx").ExternalHyperlink
  | import("docx").InternalHyperlink
  | import("docx").FootnoteReferenceRun
>;

/** The footnotes collected while blocks render; ids count up from 1. */
export interface DocxFootnotes {
  entries: Record<number, { children: DocxParagraph[] }>;
  nextId: number;
}

export function alignmentOf(
  docx: DocxModule,
  alignment?: "left" | "center" | "right" | "justify"
): (typeof docx.AlignmentType)[keyof typeof docx.AlignmentType] | undefined {
  if (!alignment) return undefined;
  const map = {
    left: docx.AlignmentType.LEFT,
    center: docx.AlignmentType.CENTER,
    right: docx.AlignmentType.RIGHT,
    justify: docx.AlignmentType.JUSTIFIED
  };
  return map[alignment];
}

function textRun(
  docx: DocxModule,
  run: DocumentTextRun,
  theme: ReturnType<typeof resolveTheme>
): import("docx").TextRun | import("docx").ExternalHyperlink | import("docx").InternalHyperlink {
  const { ExternalHyperlink, InternalHyperlink, TextRun, UnderlineType } = docx;
  const child = new TextRun({
    text: run.text,
    font: run.fontFamily ?? theme.font,
    size: (run.fontSize ?? theme.fontSize) * 2,
    ...(run.bold === true ? { bold: true } : {}),
    ...(run.italic === true ? { italics: true } : {}),
    ...(run.underline === true ? { underline: { type: UnderlineType.SINGLE } } : {}),
    ...(run.strike === true ? { strike: true } : {}),
    ...(run.superscript === true ? { superScript: true } : {}),
    ...(run.subscript === true ? { subScript: true } : {}),
    ...(run.fontColor ? { color: run.fontColor.replace(/^#/, "") } : {})
  });
  if (run.anchor) {
    return new InternalHyperlink({ children: [child], anchor: run.anchor });
  }
  if (run.link && /^https?:\/\//i.test(run.link)) {
    return new ExternalHyperlink({ children: [child], link: run.link });
  }
  return child;
}

function paragraphChildren(
  docx: DocxModule,
  block: DocumentBlock,
  theme: DocxTheme,
  footnoteReference?: (text: string) => import("docx").FootnoteReferenceRun
): DocxBody {
  if (block.runs && block.runs.length > 0) {
    const children: DocxBody = [];
    for (const run of block.runs) {
      if (typeof run.text !== "string" || run.text.length === 0) continue;
      children.push(textRun(docx, run, theme));
      if (run.footnote?.trim() && footnoteReference) {
        children.push(footnoteReference(run.footnote.trim()));
      }
    }
    return children;
  }
  if (block.paragraph) {
    return [
      textRun(
        docx,
        { text: block.paragraph, fontFamily: theme.font, fontSize: theme.fontSize },
        theme
      )
    ];
  }
  return [];
}

/** Register a footnote and return the reference run that points at it. */
function addFootnote(
  docx: DocxModule,
  theme: DocxTheme,
  footnotes: DocxFootnotes,
  text: string
): import("docx").FootnoteReferenceRun {
  const id = footnotes.nextId++;
  footnotes.entries[id] = {
    children: [
      new docx.Paragraph({
        children: [new docx.TextRun({ text, font: theme.font, size: 18 })]
      })
    ]
  };
  return new docx.FootnoteReferenceRun(id);
}

/** The block's text paragraph: its runs or plain paragraph, then its block-level footnotes. */
export function bodyParagraphs(
  docx: DocxModule,
  block: DocumentBlock,
  theme: DocxTheme,
  footnotes: DocxFootnotes
): DocxParagraph[] {
  const bodyChildren = paragraphChildren(docx, block, theme, (note) =>
    addFootnote(docx, theme, footnotes, note)
  );
  const footnoteTexts = [
    ...(typeof block.footnote === "string" && block.footnote.trim() ? [block.footnote.trim()] : []),
    ...(Array.isArray(block.footnotes)
      ? block.footnotes.filter(
          (note): note is string => typeof note === "string" && Boolean(note.trim())
        )
      : [])
  ];
  for (const note of footnoteTexts) bodyChildren.push(addFootnote(docx, theme, footnotes, note));
  if (bodyChildren.length === 0) return [];
  const alignment = alignmentOf(docx, block.alignment);
  return [
    new docx.Paragraph({
      spacing: { after: 120 },
      ...(alignment ? { alignment } : {}),
      children: bodyChildren
    })
  ];
}

/** The block's table of contents: the model's own heading (if any), then the finished field. */
export function tocParagraphs(
  docx: DocxModule,
  block: DocumentBlock,
  theme: DocxTheme,
  tocPlan: DocxTocPlan,
  blockIndex: number
): Array<DocxParagraph | import("docx").TableOfContents> {
  const { Paragraph, TextRun } = docx;
  if (!block.toc) return [];
  const out: Array<DocxParagraph | import("docx").TableOfContents> = [];
  // The visible heading is the model's, in the user's language — never an
  // invented English one. The content-control alias stays a stable name.
  const tocTitle = block.toc.title?.trim();
  if (tocTitle) {
    out.push(
      new Paragraph({
        spacing: { after: 160 },
        keepNext: true,
        children: [
          new TextRun({
            text: tocTitle,
            bold: true,
            font: theme.font,
            size: theme.fontSize * 2 + 8
          })
        ]
      })
    );
  }
  out.push(
    docxTocField(docx, tocTitle || "Table of Contents", {
      depth: block.toc.depth ?? 3,
      entries: tocPlan.entriesByToc.get(blockIndex) ?? []
    })
  );
  return out;
}

export function headingParagraph(
  docx: DocxModule,
  block: DocumentBlock,
  theme: DocxTheme,
  bookmark: string | undefined
): DocxParagraph[] {
  if (!block.heading) return [];
  const { Bookmark, HeadingLevel, Paragraph, TextRun } = docx;
  const levels = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3] as const;
  const level = Math.max(1, Math.min(3, Math.floor(block.level ?? 1)));
  const headingRun = new TextRun({ text: block.heading, font: theme.font });
  return [
    new Paragraph({
      heading: levels[level - 1]!,
      spacing: { before: 240, after: 120 },
      keepNext: true,
      children: bookmark ? [new Bookmark({ id: bookmark, children: [headingRun] })] : [headingRun]
    })
  ];
}

export function quoteParagraphs(
  docx: DocxModule,
  block: DocumentBlock,
  theme: DocxTheme
): DocxParagraph[] {
  if (!block.quote) return [];
  const { Paragraph, TextRun } = docx;
  const out = [
    new Paragraph({
      indent: { left: 720 },
      spacing: { after: 80 },
      children: [
        new TextRun({
          text: block.quote.text,
          italics: true,
          font: theme.font,
          size: theme.fontSize * 2
        })
      ]
    })
  ];
  const attr = [block.quote.author, block.quote.source].filter(Boolean).join(" — ");
  if (attr) {
    out.push(
      new Paragraph({
        indent: { left: 720 },
        spacing: { after: 160 },
        children: [
          new TextRun({ text: `— ${attr}`, font: theme.font, size: theme.fontSize * 2 - 2 })
        ]
      })
    );
  }
  return out;
}

/** The numbering reference of numbered lists; the document declares its definition. */
export const DOCX_NUMBERED_REFERENCE = "office-numbered";

/** Whether the block's list is numbered rather than bulleted. */
export function blockListIsNumbered(block: DocumentBlock): boolean {
  return block.numbered === true || block.listStyle === "numbered";
}

export function listParagraphs(
  docx: DocxModule,
  block: DocumentBlock,
  theme: DocxTheme
): DocxParagraph[] {
  const numbered = blockListIsNumbered(block);
  return (block.bullets ?? []).map(
    (item) =>
      new docx.Paragraph({
        ...(numbered
          ? { numbering: { reference: DOCX_NUMBERED_REFERENCE, level: 0 } }
          : { bullet: { level: 0 } }),
        children: [new docx.TextRun({ text: item, font: theme.font, size: theme.fontSize * 2 })]
      })
  );
}

export function codeParagraphs(docx: DocxModule, block: DocumentBlock): DocxParagraph[] {
  if (!block.code?.text) return [];
  return [
    new docx.Paragraph({
      shading: { type: docx.ShadingType.CLEAR, fill: "F4F4F5" },
      spacing: { after: 120 },
      children: [new docx.TextRun({ text: block.code.text, font: "Consolas", size: 18 })]
    })
  ];
}

type HeaderFooterSpec = {
  text?: string;
  alignment?: "left" | "center" | "right";
  pageNumber?: boolean;
};

function hfAlign(docx: DocxModule, value?: "left" | "center" | "right") {
  return value === "center"
    ? docx.AlignmentType.CENTER
    : value === "right"
      ? docx.AlignmentType.RIGHT
      : docx.AlignmentType.LEFT;
}

/** Paragraphs of a header or footer: its text, then a page number when `includePage`. */
export function headerFooterChildren(
  docx: DocxModule,
  theme: DocxTheme,
  hf: HeaderFooterSpec | undefined,
  includePage: boolean
): DocxParagraph[] {
  const { PageNumber, Paragraph, TextRun } = docx;
  const parts: DocxParagraph[] = [];
  if (hf?.text) {
    parts.push(
      new Paragraph({
        alignment: hfAlign(docx, hf.alignment),
        children: [new TextRun({ text: hf.text, font: theme.font, size: 18 })]
      })
    );
  }
  if (includePage) {
    parts.push(
      new Paragraph({
        alignment: hfAlign(docx, hf?.alignment ?? "center"),
        children: [new TextRun({ children: [PageNumber.CURRENT], font: theme.font, size: 18 })]
      })
    );
  }
  return parts;
}
