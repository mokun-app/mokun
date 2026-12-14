/**
 * Spec-driven DOCX renderer. The model emits compact JSON; the `document-docx-*`
 * modules own the OOXML of each part (text, tables, pictures); this file walks
 * the blocks and assembles the package.
 */

import { chartBlockParagraphs, imageBlockParagraphs } from "./document-docx-media.js";
import { docxTable } from "./document-docx-table.js";
import {
  blockListIsNumbered,
  bodyParagraphs,
  codeParagraphs,
  DOCX_NUMBERED_REFERENCE,
  headerFooterChildren,
  headingParagraph,
  listParagraphs,
  quoteParagraphs,
  tocParagraphs,
  type DocxFootnotes,
  type DocxModule,
  type DocxTheme
} from "./document-docx-text.js";
import type { DocumentBlock, DocxSpec } from "./document-writer-types.js";
import { resolveTheme } from "./document-writer-theme.js";
import { expandDocxGeneratedBlocks } from "./document-writer-citations.js";
import { docxLanguageDefaults } from "./document-writer-docx-language.js";
import { buildDocxTocPlan, type DocxTocPlan } from "./docx-toc-plan.js";
import type { WorkspaceGrant } from "./definitions/handlers/sandbox-roots.js";

/** A body block as a section takes it (paragraph, table, table of contents). */
type DocxChild = import("docx").FileChild;

interface BuildDocxOptions {
  workspaceRoot?: string;
  grants?: readonly WorkspaceGrant[];
  /** Collects non-fatal rendering problems (missing image, chart as table) for the caller to report. */
  warnings?: string[];
  /** word/styles.xml of a template — its styles replace the defaults. */
  externalStyles?: string;
}

async function loadDocx(): Promise<DocxModule> {
  return await import("docx");
}

/** Everything one block contributes to the body, in document order. */
async function blockChildren(
  docx: DocxModule,
  spec: DocxSpec,
  block: DocumentBlock,
  blockIndex: number,
  theme: DocxTheme,
  tocPlan: DocxTocPlan,
  footnotes: DocxFootnotes,
  options: BuildDocxOptions
): Promise<DocxChild[]> {
  const children: DocxChild[] = [];
  if (block.pageBreak) children.push(new docx.Paragraph({ children: [new docx.PageBreak()] }));
  children.push(...tocParagraphs(docx, block, theme, tocPlan, blockIndex));
  children.push(...headingParagraph(docx, block, theme, tocPlan.headingBookmarks.get(blockIndex)));
  children.push(...quoteParagraphs(docx, block, theme));
  children.push(...bodyParagraphs(docx, block, theme, footnotes));
  children.push(...listParagraphs(docx, block, theme));
  children.push(...codeParagraphs(docx, block));
  children.push(...(await chartBlockParagraphs(docx, block, theme, spec.theme, options.warnings)));
  children.push(
    ...(await imageBlockParagraphs(docx, block, theme, {
      workspaceRoot: options.workspaceRoot,
      grants: options.grants ?? [],
      warnings: options.warnings
    }))
  );
  if (block.table && block.table.columns.length > 0) {
    children.push(docxTable(docx, block.table, spec.theme));
    children.push(new docx.Paragraph({ spacing: { after: 120 }, children: [] }));
  }
  return children;
}

/** The numbered-list definition, declared only when some block lists numbered items. */
function numberingConfig(docx: DocxModule, spec: DocxSpec) {
  const used = spec.blocks.some(
    (block) => (block.bullets ?? []).length > 0 && blockListIsNumbered(block)
  );
  if (!used) return {};
  return {
    numbering: {
      config: [
        {
          reference: DOCX_NUMBERED_REFERENCE,
          levels: [
            {
              level: 0,
              format: docx.LevelFormat.DECIMAL,
              text: "%1.",
              alignment: docx.AlignmentType.LEFT
            }
          ]
        }
      ]
    }
  };
}

/** The header and footer sections. */
function headerFooterSections(
  docx: DocxModule,
  spec: DocxSpec,
  theme: DocxTheme,
  warnings: string[] | undefined
) {
  // One page number per page: `pageNumber` / footer.pageNumber put it in the
  // footer; the header carries it only when only the header asked. Asking for
  // both would print it top and bottom.
  const footerPage = Boolean(spec.footer?.pageNumber || spec.pageNumber);
  const headerPage = Boolean(spec.header?.pageNumber) && !footerPage;
  if (spec.header?.pageNumber && footerPage) {
    warnings?.push(
      "page number shown once, in the footer (header.pageNumber and a footer page number were both set)"
    );
  }
  const headerChildren = headerFooterChildren(docx, theme, spec.header, headerPage);
  const footerChildren = headerFooterChildren(docx, theme, spec.footer, footerPage);
  return {
    ...(headerChildren.length > 0
      ? { headers: { default: new docx.Header({ children: headerChildren }) } }
      : {}),
    ...(footerChildren.length > 0
      ? { footers: { default: new docx.Footer({ children: footerChildren }) } }
      : {})
  };
}

export async function buildDocx(spec: DocxSpec, options: BuildDocxOptions = {}): Promise<Buffer> {
  spec = expandDocxGeneratedBlocks(spec);
  const docx = await loadDocx();
  const { AlignmentType, Document, HeadingLevel, Packer, Paragraph, TextRun } = docx;
  const theme = resolveTheme(spec.theme);
  const children: DocxChild[] = [];
  const footnotes: DocxFootnotes = { entries: {}, nextId: 1 };

  if (spec.title) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.TITLE,
        alignment: AlignmentType.LEFT,
        children: [new TextRun({ text: spec.title, font: theme.font })]
      })
    );
  }

  // The TOC ships finished (cached entries, not a dirty field) — see docx-toc-plan.ts.
  const tocPlan = buildDocxTocPlan(spec, theme.fontSize);
  for (const [blockIndex, block] of spec.blocks.entries()) {
    children.push(
      ...(await blockChildren(docx, spec, block, blockIndex, theme, tocPlan, footnotes, options))
    );
  }

  const languageDefaults = docxLanguageDefaults(spec);
  const document = new Document({
    ...(options.externalStyles
      ? { externalStyles: options.externalStyles }
      : languageDefaults
        ? { styles: { default: { document: languageDefaults } } }
        : {}),
    ...(spec.properties?.author ? { creator: spec.properties.author } : {}),
    ...((spec.properties?.title ?? spec.title)
      ? { title: spec.properties?.title ?? spec.title }
      : {}),
    ...(spec.properties?.subject ? { subject: spec.properties.subject } : {}),
    ...(spec.properties?.keywords ? { keywords: spec.properties.keywords } : {}),
    ...(spec.properties?.company ? { description: spec.properties.company } : {}),
    ...(Object.keys(footnotes.entries).length > 0 ? { footnotes: footnotes.entries } : {}),
    ...numberingConfig(docx, spec),
    sections: [{ children, ...headerFooterSections(docx, spec, theme, options.warnings) }]
  });
  return await Packer.toBuffer(document);
}
