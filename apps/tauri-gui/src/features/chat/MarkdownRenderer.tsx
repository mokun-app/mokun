/**
 * Safe markdown rendering: `react-markdown` + `remark-gfm`, raw HTML disabled
 * (no `rehype-raw` — generated markup stays inert text). Links and images go
 * through `markdown-parser.ts` policy; diagram/math/html fences render via
 * isolated Mermaid/KaTeX/iframe boundaries. Live streaming text uses
 * `StreamingAnswer` + `streaming-markdown-reveal.ts` (Swift
 * `StreamingMarkdownReveal`) before this renderer sees the slice.
 */

import type { JSX, ReactNode } from "react";
import { memo, useMemo, useRef, useState } from "react";
import ReactMarkdown, { defaultUrlTransform, type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  classifyCodeBlock,
  codeLanguage,
  extractFootnotes,
  fenceDisplayMath,
  resolveMarkdownImage,
  resolveMarkdownLink
} from "../../ui/markdown/markdown-parser.js";
import { MarkdownFootnotesBlock } from "./MarkdownFootnotesBlock.js";
import {
  fontStacks,
  paletteFor,
  radii,
  typeScale,
  type ThemeMode,
  weights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { MermaidBlock } from "./mermaid/MermaidBlock.js";
import { MathBlock } from "./MathBlock.js";
import { HtmlSnippetBlock } from "./HtmlSnippetBlock.js";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock.js";
import { MarkdownOpenFence } from "./MarkdownOpenFence.js";
import {
  Blockquote,
  Heading,
  InlineCode,
  ListItem,
  ListOl,
  ListUl,
  Paragraph,
  ProseContext,
  Rule,
  Table,
  TableCell,
  TableRow,
  TableSection
} from "./MarkdownBlocks.js";
import { rehypeTranscriptBlocks } from "./markdown-block-annotations.js";
import { markdownSpacing, proseLineHeight } from "./markdown-prose-metrics.js";
import { bodyText, useProseFace } from "./prose-face.js";
import type { ChatCitation } from "../../domain/presentation.js";
import { CitationInlineChip } from "./Citations.js";
import { citationChipNumber, citationUrlsMatch } from "./inline-citations.js";
import { citationOpenTarget, managedPathFromFileUrl } from "../../ui/markdown/safe-link-policy.js";
import { FileLink, useFileLinkOpener, type FileLinkOpener } from "./markdown-file-link.js";
import { MarkdownWebLink } from "./MarkdownWebLink.js";
import { settingsPaneOfLink } from "../settings/settings-link.js";
import { StepImagePreview } from "./StepImagePreview.js";
import { answerImageRef, useStepImageHost } from "./step-image-host.js";
import { uiText } from "../../i18n/ui-text.js";
import type { StreamingBlocks } from "./streaming-markdown-blocks.js";

/**
 * react-markdown blanks `file:` URLs; keep them so runtime attachment
 * citations (`[n](<file:///…/uploads/…#page=3>)`) reach the `a` policy,
 * which renders them as chips for attested turn sources and as file links
 * when an opener is in context.
 */
function transcriptUrlTransform(url: string): string {
  return managedPathFromFileUrl(url) !== null || settingsPaneOfLink(url) !== null
    ? url
    : defaultUrlTransform(url);
}

/** Raw fenced source for executable blocks (diagrams/math render from text). */
function fencedSource(
  node:
    | {
        children?: Array<{ type?: string; tagName?: string; value?: string; children?: unknown[] }>;
      }
    | undefined
): string {
  const first = node?.children?.[0];
  if (!first || first.type !== "element" || first.tagName !== "code") return "";
  const collect = (children: unknown[]): string =>
    children
      .map((child) => {
        if (typeof child !== "object" || child === null) return "";
        const record = child as { type?: string; value?: string; children?: unknown[] };
        if (record.type === "text") return record.value ?? "";
        if (Array.isArray(record.children)) return collect(record.children);
        return "";
      })
      .join("");
  const raw = first.children;
  return Array.isArray(raw) ? collect(raw).replace(/\n$/, "") : "";
}

function RemoteImage({
  mode,
  href,
  alt
}: {
  mode: ThemeMode;
  href: string;
  alt: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
        {uiText("chat.markdown.imageUnavailable")}
      </span>
    );
  }
  return (
    <img
      src={href}
      alt={alt}
      loading="lazy"
      onError={() => setFailed(true)}
      style={{ maxWidth: 420, width: "100%", borderRadius: radii.row }}
    />
  );
}

function ImageBlock({
  mode,
  src,
  alt
}: {
  mode: ThemeMode;
  src: string;
  alt: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  const resolved = resolveMarkdownImage(src);
  const host = useStepImageHost();
  const localRef = resolved.kind === "remote" || !host ? null : answerImageRef(src);
  const caption = (
    <figcaption style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
      {alt || src}
    </figcaption>
  );
  return (
    <figure
      style={{
        margin: "8px 0",
        padding: 8,
        background: palette.panelBackground,
        border: `1px solid ${palette.borderSoft}`,
        borderRadius: radii.control,
        maxWidth: 436
      }}
    >
      {resolved.kind === "remote" ? (
        <RemoteImage mode={mode} href={resolved.href} alt={alt} />
      ) : host && localRef ? (
        <StepImagePreview mode={mode} host={host} imageRef={localRef} fallback={caption} />
      ) : (
        caption
      )}
      {resolved.kind === "remote" && alt ? (
        <figcaption style={{ ...sizeStyle("caption"), color: palette.inkMuted, marginTop: 4 }}>
          {alt}
        </figcaption>
      ) : null}
    </figure>
  );
}

/** Plain text of a hast node (link label for citation-chip detection). */
function nodeText(node: unknown): string {
  if (typeof node !== "object" || node === null) return "";
  const record = node as { type?: string; value?: string; children?: unknown[] };
  if (record.type === "text") return record.value ?? "";
  return Array.isArray(record.children) ? record.children.map(nodeText).join("") : "";
}

function componentsFor(
  mode: ThemeMode,
  citations: ReadonlyArray<ChatCitation>,
  chatFontSize: number,
  openFileLink: FileLinkOpener | null
): Components {
  return {
    a({ node, href, children }): JSX.Element {
      const resolved = resolveMarkdownLink(href);
      if (resolved.kind === "text") {
        // Attachment `file:` citations open natively, and only when the URL
        // is one of this turn's sources; any other file link is a file
        // reference the app opener routes (editor / Canvas / native), or
        // text when there is no opener.
        const target = citations.length > 0 ? citationOpenTarget(href) : null;
        const attested =
          target?.kind === "managedPath" &&
          citations.some((citation) => citationUrlsMatch(citation.url, target.href));
        const number =
          target && attested ? citationChipNumber(nodeText(node), target.href, citations) : null;
        if (target && number !== null) {
          return (
            <CitationInlineChip
              mode={mode}
              number={number}
              href={target.href}
              fontSize={chatFontSize}
            />
          );
        }
        if (
          openFileLink &&
          typeof href === "string" &&
          (managedPathFromFileUrl(href) !== null || settingsPaneOfLink(href) !== null)
        ) {
          return (
            <FileLink mode={mode} href={href.trim()} onOpen={openFileLink}>
              {children}
            </FileLink>
          );
        }
        return <>{children}</>;
      }
      // Swift InlineMarkdown: with turn sources present, numeric link runs
      // (`[n](<url>)` from `inline-citations.ts`) paint as round accent chips.
      const number =
        citations.length > 0 ? citationChipNumber(nodeText(node), resolved.href, citations) : null;
      if (number !== null) {
        return (
          <CitationInlineChip
            mode={mode}
            number={number}
            href={resolved.href}
            fontSize={chatFontSize}
          />
        );
      }
      return (
        <MarkdownWebLink mode={mode} href={resolved.href}>
          {children}
        </MarkdownWebLink>
      );
    },
    img({ src, alt }): JSX.Element {
      return <ImageBlock mode={mode} src={typeof src === "string" ? src : ""} alt={alt ?? ""} />;
    },
    pre({ node, children }): JSX.Element {
      let className: string | undefined;
      const first = node?.children?.[0];
      if (first && first.type === "element" && first.tagName === "code") {
        const raw = first.properties?.className;
        className = Array.isArray(raw) ? raw.join(" ") : typeof raw === "string" ? raw : undefined;
      }
      const language = codeLanguage(className);
      const kind = classifyCodeBlock(language);
      if (kind === "diagram") return <MermaidBlock mode={mode} code={fencedSource(node)} />;
      if (kind === "math") return <MathBlock mode={mode} tex={fencedSource(node)} />;
      if (kind === "html") return <HtmlSnippetBlock mode={mode} html={fencedSource(node)} />;
      return (
        <MarkdownCodeBlock language={language ?? null} kind={kind} source={fencedSource(node)}>
          {children}
        </MarkdownCodeBlock>
      );
    },
    code: InlineCode,
    h1: (props) => <Heading {...props} level={1} />,
    h2: (props) => <Heading {...props} level={2} />,
    h3: (props) => <Heading {...props} level={3} />,
    h4: (props) => <Heading {...props} level={4} />,
    h5: (props) => <Heading {...props} level={5} />,
    h6: (props) => <Heading {...props} level={6} />,
    hr: Rule,
    ul: ListUl,
    ol: ListOl,
    li: ListItem,
    strong({ children }): JSX.Element {
      return <strong style={{ fontWeight: weights.bold }}>{children}</strong>;
    },
    table: Table,
    thead: TableSection,
    tbody: TableSection,
    tr: TableRow,
    th: (props) => <TableCell {...props} header={true} />,
    td: (props) => <TableCell {...props} header={false} />,
    blockquote: Blockquote,
    input({ checked, disabled }): JSX.Element {
      return (
        <input
          type="checkbox"
          className="cx-checkbox"
          checked={checked}
          disabled={disabled !== false}
          readOnly
          aria-label={uiText("chat.markdown.taskItem")}
        />
      );
    },
    p({ node, children }): JSX.Element {
      // A lone image paragraph unwraps so block-level figures never nest in <p>.
      const only = node?.children?.filter(
        (child) => child.type !== "text" || child.value.trim().length > 0
      );
      if (only?.length === 1 && only[0]?.type === "element" && only[0].tagName === "img") {
        return <>{children as ReactNode}</>;
      }
      return <Paragraph>{children as ReactNode}</Paragraph>;
    }
  };
}

export interface MarkdownRendererProps {
  mode: ThemeMode;
  text: string;
  /** Appearance chat font size (Swift `chatFontSize`); defaults to 14. */
  fontSize?: number;
  /** Turn sources — numeric citation links render as inline chips. */
  citations?: ReadonlyArray<ChatCitation>;
  /** Question / consent surfaces: fenced code wraps (Swift `markdownWrapsCodeBlocks`). */
  wrapCodeBlocks?: boolean;
  /**
   * Streaming: `text` already split by `splitStreamingBlocks`; settled blocks
   * render as memoized siblings and only the tail is re-parsed (an unclosed
   * fence is painted unparsed). Footnotes can only occur in the tail.
   */
  blocks?: StreamingBlocks | null;
  /**
   * Notes set in the chrome face (Swift `markdownPreferUiFont` +
   * `markdownProseForeground`): in rail ink, or the named ink.
   */
  chrome?: "rail" | "ink" | "muted";
}

interface MarkdownBodyProps {
  body: string;
  components: Components;
  rehypePlugins: Options["rehypePlugins"];
}

/** One parsed Markdown run; equal text with the same components skips the parse. */
const MarkdownBody = memo(function MarkdownBody({
  body,
  components,
  rehypePlugins
}: MarkdownBodyProps): JSX.Element {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={rehypePlugins}
      urlTransform={transcriptUrlTransform}
      components={components}
    >
      {fenceDisplayMath(body)}
    </ReactMarkdown>
  );
});

function sameCitationUrls(
  a: ReadonlyArray<ChatCitation> | undefined,
  b: ReadonlyArray<ChatCitation> | undefined
): boolean {
  if (a === b) return true;
  const left = a ?? NO_CITATIONS;
  const right = b ?? NO_CITATIONS;
  return left.length === right.length && left.every((c, i) => c.url === right[i]!.url);
}

/** Only the citation URLs shape the output, so a fresh-but-equal array must not re-render. */
function sameMarkdownProps(a: MarkdownRendererProps, b: MarkdownRendererProps): boolean {
  return (
    a.mode === b.mode &&
    a.text === b.text &&
    a.fontSize === b.fontSize &&
    a.wrapCodeBlocks === b.wrapCodeBlocks &&
    a.chrome === b.chrome &&
    (a.blocks ?? null) === (b.blocks ?? null) &&
    sameCitationUrls(a.citations, b.citations)
  );
}

const NO_CITATIONS: ReadonlyArray<ChatCitation> = [];

/**
 * Swift `MarkdownText`: blocks stack at 12pt; prose in the serif face with
 * `lineSpacing = 0.35 × fontSize` (see `markdown-prose-metrics.ts`).
 */
function MarkdownRendererView({
  mode,
  text,
  fontSize,
  citations = NO_CITATIONS,
  wrapCodeBlocks = false,
  blocks = null,
  chrome
}: MarkdownRendererProps): JSX.Element {
  const chatFontSize = fontSize ?? typeScale.chatBase;
  const face = useProseFace();
  // Thoughts, rails and side notes (`chrome`) keep their own face whatever the surface.
  const bodyFace = chrome === undefined ? face : "serif";
  const bodyStyle = useMemo(() => bodyText(bodyFace, chatFontSize), [bodyFace, chatFontSize]);
  // File links call the latest opener; only its presence shapes the
  // components, so a new opener identity never remounts the markdown.
  const opener = useFileLinkOpener();
  const openerRef = useRef(opener);
  openerRef.current = opener;
  const hasOpener = opener !== null;
  // Keyed by URL content: a fresh-but-equal citations array must not mint new
  // component identities (that would remount the whole markdown subtree).
  const citationKey = citations.map((citation) => citation.url).join("\n");
  const components = useMemo(
    () =>
      componentsFor(
        mode,
        citationKey ? citationKey.split("\n").map((url) => ({ url })) : NO_CITATIONS,
        chatFontSize,
        hasOpener ? (href: string) => openerRef.current?.(href) : null
      ),
    [mode, citationKey, chatFontSize, hasOpener]
  );
  const rehypePlugins = useMemo(
    (): Options["rehypePlugins"] => [[rehypeTranscriptBlocks, { chatFontSize }]],
    [chatFontSize]
  );
  // Swift `extractFootnotes`: definitions become a trailing block, refs superscripts.
  const tailText = blocks ? blocks.tail : text;
  const { body, footnotes } = useMemo(() => extractFootnotes(tailText), [tailText]);
  const context = useMemo(
    () => ({ mode, chatFontSize, body: bodyStyle, wrapCodeBlocks }),
    [mode, chatFontSize, bodyStyle, wrapCodeBlocks]
  );
  return (
    <ProseContext.Provider value={context}>
      <div
        data-role="markdown"
        className={chrome === undefined ? bodyStyle.className : undefined}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: markdownSpacing(chatFontSize).block,
          hyphens: "none",
          fontFamily: chrome === undefined ? bodyStyle.fontFamily : fontStacks.chrome,
          fontSize: chrome === undefined ? bodyStyle.fontSize : chatFontSize,
          lineHeight:
            chrome === undefined
              ? `${bodyStyle.lineHeight}px`
              : `${proseLineHeight(chatFontSize, chatFontSize, typeScale.secondaryLineSpacing)}px`,
          color:
            chrome === undefined || chrome === "ink"
              ? paletteFor(mode).ink
              : chrome === "muted"
                ? paletteFor(mode).inkMuted
                : paletteFor(mode).railInk,
          overflowWrap: "anywhere",
          // AppKit's standard line-break strategy pushes a lone last word down
          // (no orphans); `pretty` is the CSS equivalent.
          textWrap: "pretty",
          textAlign: "start"
        }}
      >
        {blocks ? (
          [...blocks.settled, null].map((piece, index) =>
            piece === null && blocks.tailIsOpenFence ? (
              <MarkdownOpenFence key={index} tail={blocks.tail} />
            ) : (
              <MarkdownBody
                key={index}
                body={piece ?? body}
                components={components}
                rehypePlugins={rehypePlugins}
              />
            )
          )
        ) : (
          <MarkdownBody body={body} components={components} rehypePlugins={rehypePlugins} />
        )}
        {footnotes.length > 0 ? (
          <MarkdownFootnotesBlock
            mode={mode}
            face={bodyStyle.face}
            footnotes={footnotes}
            renderText={(note) => (
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                urlTransform={transcriptUrlTransform}
                components={components}
              >
                {note}
              </ReactMarkdown>
            )}
          />
        ) : null}
      </div>
    </ProseContext.Provider>
  );
}

export const MarkdownRenderer = memo(MarkdownRendererView, sameMarkdownProps);
