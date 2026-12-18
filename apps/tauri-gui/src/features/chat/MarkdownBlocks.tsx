/**
 * Transcript markdown block views — Swift `MarkdownBlocks.swift` (lists,
 * blockquote), `HeadingBlock` / `MarkdownSectionDivider` (MarkdownRenderer)
 * and `TableBlock` (MarkdownTableBlock). Structural facts (section dividers,
 * list markers, table column plan) come from `markdown-block-annotations.ts`;
 * metrics from `markdown-prose-metrics.ts`. Components read their theme and
 * chat font size from `ProseContext`, set once by `MarkdownRenderer`.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { Children, createContext, isValidElement, useContext, useRef } from "react";
import {
  blendOver,
  chatSize,
  fontStacks,
  paletteFor,
  proseMatchedSize,
  typeScale,
  withAlpha,
  type ThemeMode,
  radii,
  weights
} from "../../ui/theme/tokens.js";
import { useStripFade } from "../../ui/primitives/HorizontalStrip.js";
import { readAnnotation } from "./markdown-block-annotations.js";
import { bodyText, faceSize, headingFaceStyle, type BodyText } from "./prose-face.js";
import {
  PROSE_LINE_BOX_RATIO,
  TABLE_LINE_SPACING_SCALE,
  headingFontSize,
  headingTopPadding,
  markdownLayout,
  markdownSpacing,
  flowBlockTrim,
  proseLineHeight
} from "./markdown-prose-metrics.js";

export interface ProseContextValue {
  mode: ThemeMode;
  chatFontSize: number;
  /** Body text style (face, size, line height); chrome renderers keep the serif metrics and set their own face. */
  body: BodyText;
  /** Consent / question surfaces: fenced code wraps instead of scrolling sideways. */
  wrapCodeBlocks?: boolean;
}

export const ProseContext = createContext<ProseContextValue>({
  mode: "light",
  chatFontSize: typeScale.chatDefault,
  body: bodyText("serif", typeScale.chatDefault)
});
/** List content trims its own leading; nested paragraphs must not trim again. */
const InListContext = createContext(false);
const InPreContext = createContext(false);
const TableContext = createContext<{ template: string }>({ template: "" });

type BlockProps = { node?: unknown; children?: ReactNode };

/**
 * SwiftUI `.overlay(RoundedRectangle.stroke(lineWidth: 1))` straddles the
 * edge: at 1× it rasterizes as two half-alpha pixel rows. An inner border plus
 * an outer ring at half the alpha reproduces that edge.
 */
export function hairlineStroke(color: string, alpha: number): CSSProperties {
  const half = withAlpha(color, alpha / 2);
  return { border: `1px solid ${half}`, boxShadow: `0 0 0 1px ${half}` };
}

/** Swift `Divider()` in the transcript — ink at 18% (measured, both themes). */
export function ruleColor(mode: ThemeMode): string {
  return withAlpha(paletteFor(mode).ink, 0.18);
}

function trimMargins(trim: number): CSSProperties {
  return { marginTop: -trim, marginBottom: -trim };
}

export function Paragraph({ children }: BlockProps): JSX.Element {
  const { body } = useContext(ProseContext);
  const inList = useContext(InListContext);
  return (
    <p dir="auto" style={inList ? { margin: 0 } : { margin: 0, ...trimMargins(body.flowTrim) }}>
      {children}
    </p>
  );
}

export function Heading({ node, children, level }: BlockProps & { level: number }): JSX.Element {
  const { mode, chatFontSize, body } = useContext(ProseContext);
  const palette = paletteFor(mode);
  const size = headingFontSize(level, chatFontSize);
  const serifHeading = headingFaceStyle(body.face);
  const trim = flowBlockTrim(size);
  const Tag = `h${Math.min(6, Math.max(1, level))}` as "h1";
  const divider = readAnnotation(node, "dataSectionDivider") === "true";
  return (
    <>
      {divider ? (
        <div
          role="separator"
          data-role="section-divider"
          style={{
            height: 1,
            flexShrink: 0,
            margin: "2px 0 -2px",
            background: blendOver(
              palette.border,
              0.58,
              blendOver(palette.ink, 0.18, palette.windowBackground)
            )
          }}
        />
      ) : null}
      <Tag
        dir="auto"
        className={serifHeading?.className}
        style={{
          margin: 0,
          ...(serifHeading ? { fontFamily: serifHeading.fontFamily } : {}),
          marginTop: headingTopPadding(level) - trim,
          marginBottom: -trim,
          fontSize: size,
          fontWeight: weights.bold,
          lineHeight: `${proseLineHeight(chatFontSize, size)}px`,
          color: palette.ink
        }}
      >
        {children}
      </Tag>
    </>
  );
}

export function Rule(): JSX.Element {
  const { mode } = useContext(ProseContext);
  return (
    <hr
      style={{
        border: 0,
        height: 1,
        flexShrink: 0,
        margin: 0,
        background: ruleColor(mode)
      }}
    />
  );
}

export function List({ node, children, ordered }: BlockProps & { ordered: boolean }): JSX.Element {
  const inList = useContext(InListContext);
  const { chatFontSize } = useContext(ProseContext);
  const Tag = ordered ? "ol" : "ul";
  void node;
  return (
    <Tag
      data-list={ordered ? "ordered" : "bullet"}
      style={{
        listStyle: "none",
        margin: 0,
        padding: 0,
        marginInlineStart: inList ? markdownLayout.nestedIndent : 0,
        display: "flex",
        flexDirection: "column",
        gap: markdownSpacing(chatFontSize).listItem
      }}
    >
      {children}
    </Tag>
  );
}

function isNestedList(child: ReactNode): boolean {
  if (!isValidElement(child)) return false;
  return child.type === ListUl || child.type === ListOl;
}

export function ListItem({ node, children }: BlockProps): JSX.Element {
  const { mode, chatFontSize, body } = useContext(ProseContext);
  const palette = paletteFor(mode);
  const marker = readAnnotation(node, "dataMarker");
  const ordered = readAnnotation(node, "dataListKind") === "ordered";
  const all = Children.toArray(children);
  const nested = all.filter(isNestedList);
  const inline = all.filter((child) => !isNestedList(child));
  const trim = trimMargins(body.flowTrim);
  return (
    <li
      style={{
        display: "flex",
        flexDirection: "column",
        gap: markdownSpacing(chatFontSize).listItem
      }}
    >
      {/* Top-aligned, not baseline: marker and text share one line box, and a
          bold marker's different ascent must not grow the row (Swift pitch). */}
      <div
        dir="auto"
        style={{ display: "flex", alignItems: "flex-start", gap: markdownLayout.markerGap }}
      >
        {marker ? (
          <span
            aria-hidden="true"
            data-role="list-marker"
            style={{
              ...trim,
              flexShrink: 0,
              ...(ordered
                ? {
                    minWidth: markdownLayout.numberMinWidth,
                    textAlign: "end",
                    fontWeight: weights.bold,
                    color: withAlpha(palette.accent, 0.95)
                  }
                : {
                    width: markdownLayout.bulletWidth,
                    textAlign: "center",
                    lineHeight: `${body.lineHeight}px`,
                    // Pagella's bullet paints ~1px larger/lower than Palatino's; the sans one does not.
                    ...(body.face === "serif"
                      ? { fontSize: "0.88em", position: "relative" as const, top: -1 }
                      : {}),
                    color: withAlpha(palette.accent, 0.85)
                  })
            }}
          >
            {marker}
          </span>
        ) : null}
        <div style={{ ...trim, flex: 1, minWidth: 0 }}>
          <InListContext.Provider value={true}>{inline}</InListContext.Provider>
        </div>
      </div>
      {nested.length > 0 ? (
        <InListContext.Provider value={true}>{nested}</InListContext.Provider>
      ) : null}
    </li>
  );
}

export function ListUl(props: BlockProps): JSX.Element {
  return <List {...props} ordered={false} />;
}

export function ListOl(props: BlockProps): JSX.Element {
  return <List {...props} ordered={true} />;
}

export function Blockquote({ children }: BlockProps): JSX.Element {
  const { mode, chatFontSize } = useContext(ProseContext);
  const palette = paletteFor(mode);
  return (
    <blockquote dir="auto" style={{ margin: 0, display: "flex", gap: 10 }}>
      <span
        aria-hidden="true"
        style={{ width: 3, flexShrink: 0, borderRadius: radii.tick, background: palette.border }}
      />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          gap: markdownSpacing(chatFontSize).block,
          color: palette.inkSecondary
        }}
      >
        {children}
      </div>
    </blockquote>
  );
}

/**
 * A token longer than the line still wraps inside itself (every character
 * stays visible), filling each line: `break-all` stops the browser from
 * preferring the break after a hyphen, which at narrow widths rendered
 * `--config=…` as `--` / `config=…`.
 */
const WHOLE_TOKEN_STYLE: CSSProperties = {
  display: "inline-block",
  maxWidth: "100%",
  overflowWrap: "anywhere",
  wordBreak: "break-all"
};

/**
 * Wrapped code (question surfaces) breaks lines only between whitespace-
 * separated tokens: the browser's default break after `-` would render
 * `--changed-only` as `-` / `-changed-only`, misstating the command the user
 * approves. The DOM text is unchanged, so selection and copy stay verbatim.
 */
export function keepTokensWhole(children: ReactNode): ReactNode {
  return Children.map(children, (child) =>
    typeof child === "string"
      ? child.split(/(\s+)/).map((part, index) =>
          part.length === 0 || /^\s+$/.test(part) ? (
            part
          ) : (
            <span key={index} style={WHOLE_TOKEN_STYLE}>
              {part}
            </span>
          )
        )
      : child
  );
}

export function InlineCode({
  className,
  children
}: BlockProps & { className?: string | undefined }): JSX.Element {
  const { mode, chatFontSize, wrapCodeBlocks } = useContext(ProseContext);
  const inPre = useContext(InPreContext);
  const palette = paletteFor(mode);
  return (
    <code
      className={className}
      style={{
        fontFamily: fontStacks.mono,
        overflowWrap: inPre && !wrapCodeBlocks ? "normal" : "anywhere",
        ...(inPre
          ? { fontSize: proseMatchedSize(chatFontSize) }
          : {
              fontSize: `${typeScale.inlineCodeEm}em`,
              // Mono inside serif prose must not grow the line box (mixed-font strut).
              lineHeight: 1,
              padding: `0.12em ${typeScale.inlineCodePaddingEm}em`,
              borderRadius: radii.inlineCode,
              background: palette.inlineCodeFill,
              color: palette.ink,
              boxDecorationBreak: "clone",
              WebkitBoxDecorationBreak: "clone"
            })
      }}
    >
      {inPre && wrapCodeBlocks ? keepTokensWhole(children) : children}
    </code>
  );
}

export function PreScope({ children }: { children: ReactNode }): JSX.Element {
  return <InPreContext.Provider value={true}>{children}</InPreContext.Provider>;
}

/** Swift `TableBlock`: rounded surface, header tint, zebra rows, hairlines. */
export function Table({ node, children }: BlockProps): JSX.Element {
  const { mode } = useContext(ProseContext);
  const palette = paletteFor(mode);
  const template = readAnnotation(node, "dataTemplate") ?? "";
  const naturalTotal = Number(readAnnotation(node, "dataNaturalTotal") ?? "0");
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const fade = useStripFade(scrollerRef);
  return (
    <div data-role="markdown-table" style={{ flexShrink: 0 }}>
      <div
        style={{
          borderRadius: radii.control,
          ...hairlineStroke(palette.borderSoft, 0.9),
          background: palette.windowBackground,
          paddingBottom: 6,
          overflow: "hidden"
        }}
      >
        <div ref={scrollerRef} style={{ overflowX: "auto", ...fade }}>
          <div role="table" style={{ minWidth: naturalTotal > 0 ? naturalTotal : undefined }}>
            <TableContext.Provider value={{ template }}>{children}</TableContext.Provider>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TableSection({ children }: BlockProps): JSX.Element {
  return <div role="rowgroup">{children}</div>;
}

export function TableRow({ node, children }: BlockProps): JSX.Element {
  const { mode } = useContext(ProseContext);
  const { template } = useContext(TableContext);
  const palette = paletteFor(mode);
  const row = readAnnotation(node, "dataRow");
  const isHeader = row === "header";
  const index = Number(row);
  const last = readAnnotation(node, "dataLastRow") === "true";
  const background = isHeader
    ? withAlpha(palette.panelMuted, 0.82)
    : index % 2 === 1
      ? withAlpha(palette.panelMuted, 0.32)
      : "transparent";
  return (
    <div
      role="row"
      style={{
        display: "grid",
        gridTemplateColumns: template || undefined,
        gridAutoFlow: template ? undefined : "column",
        background,
        borderBottom: last ? undefined : `1px solid ${withAlpha(palette.border, 0.85)}`
      }}
    >
      {children}
    </div>
  );
}

const ALIGN_TO_JUSTIFY: Record<string, CSSProperties["justifyContent"]> = {
  start: "flex-start",
  left: "flex-start",
  center: "center",
  end: "flex-end",
  right: "flex-end"
};

export function TableCell({
  node,
  children,
  header,
  style
}: BlockProps & { header: boolean; style?: CSSProperties | undefined }): JSX.Element {
  const { mode, chatFontSize, body } = useContext(ProseContext);
  const palette = paletteFor(mode);
  const pathCol =
    readAnnotation(node, "dataPathCol") === "true" ||
    readAnnotation(node, "dataCodeOnly") === "true";
  const lastCol = readAnnotation(node, "dataLastCol") === "true";
  const align = typeof style?.textAlign === "string" ? style.textAlign : "start";
  const cellSize = chatSize(chatFontSize, -1, 12, 18);
  const bodySize = faceSize(body.face, cellSize);
  const font: CSSProperties = pathCol
    ? {
        fontFamily: fontStacks.mono,
        fontSize: proseMatchedSize(chatFontSize),
        fontWeight: header ? weights.semibold : weights.regular,
        lineHeight: 1.2
      }
    : header
      ? {
          fontFamily: fontStacks.chrome,
          fontSize: faceSize(body.face, chatSize(chatFontSize, -1, 11, 15)),
          fontWeight: weights.semibold,
          lineHeight: 1.25
        }
      : {
          fontSize: bodySize,
          lineHeight: `${proseLineHeight(body.fontSize, bodySize, TABLE_LINE_SPACING_SCALE, PROSE_LINE_BOX_RATIO, body.face)}px`
        };
  return (
    <div
      role={header ? "columnheader" : "cell"}
      dir="auto"
      style={{
        ...font,
        display: "flex",
        alignItems: "center",
        justifyContent: ALIGN_TO_JUSTIFY[align] ?? "flex-start",
        textAlign: align as CSSProperties["textAlign"],
        minWidth: 0,
        minHeight: 36,
        padding: "10px 14px",
        color: header ? palette.inkSecondary : palette.ink,
        borderInlineEnd: lastCol
          ? undefined
          : `1px solid ${withAlpha(palette.borderSoft, header ? 0.85 : 0.65)}`,
        overflowWrap: pathCol ? "normal" : "anywhere",
        whiteSpace: pathCol ? "nowrap" : undefined
      }}
    >
      <span style={{ minWidth: 0 }}>{children}</span>
    </div>
  );
}
