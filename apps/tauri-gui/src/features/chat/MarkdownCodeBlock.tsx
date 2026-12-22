/**
 * Fenced code block chrome — Swift `CodeBlock` (`MarkdownInline.swift`):
 * panel surface, 8pt radius hairline, lowercase mono language caption, mono
 * body at the prose-matched size, hover copy chip in the top-trailing corner.
 */

import type { JSX, ReactNode } from "react";
import { useContext, useEffect, useState } from "react";
import { useTransientFlag } from "../../ui/primitives/use-transient-flag.js";
import {
  chatSize,
  fontStacks,
  paletteFor,
  proseMatchedSize,
  withAlpha,
  motion,
  radii,
  weights,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PreScope, ProseContext } from "./MarkdownBlocks.js";
import { CrossFade } from "./CrossFade.js";
import { uiText } from "../../i18n/ui-text.js";
import type { SyntaxRun } from "../editor/editor-highlight.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { CODE_LINE_HEIGHT_RATIO } from "./markdown-prose-metrics.js";
import { trimEnds } from "../../domain/char-trim.js";

/**
 * Syntax runs for the block, loaded lazily (the parser packs are code-split);
 * null until they arrive or for an unknown language, and the plain markdown
 * children render meanwhile.
 */
function useSyntaxRuns(
  source: string,
  language: string | null,
  mode: ThemeMode,
  enabled: boolean
): SyntaxRun[] | null {
  const [runs, setRuns] = useState<SyntaxRun[] | null>(null);
  useEffect(() => {
    if (!enabled || !language) {
      setRuns(null);
      return;
    }
    let live = true;
    void import("../editor/editor-highlight.js")
      .then((engine) => engine.highlightSnippet(source.replace(/\n$/, ""), language, mode))
      .then((next) => {
        if (live) setRuns(next);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [source, language, mode, enabled]);
  return runs;
}

export function MarkdownCodeBlock({
  language,
  kind,
  source,
  children
}: {
  language: string | null;
  kind: string;
  source: string;
  children: ReactNode;
}): JSX.Element {
  const { mode, chatFontSize, wrapCodeBlocks } = useContext(ProseContext);
  const palette = paletteFor(mode);
  const [hovering, setHovering] = useState(false);
  const [copied, flashCopied] = useTransientFlag();
  const runs = useSyntaxRuns(source, language, mode, !wrapCodeBlocks);
  const copy = (): void => {
    void navigator.clipboard?.writeText(trimEnds(source, "\n")).catch(() => undefined);
    flashCopied();
  };
  return (
    <div
      data-code-kind={kind}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      style={{
        position: "relative",
        flexShrink: 0,
        background: palette.panelBackground,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        borderRadius: radii.row,
        overflow: "hidden"
      }}
    >
      {language ? (
        <div
          style={{
            padding: "4px 10px 0",
            fontFamily: fontStacks.mono,
            fontSize: chatSize(chatFontSize, -4, 10, 11),
            fontWeight: weights.medium,
            lineHeight: 1.2,
            color: palette.inkMuted
          }}
        >
          {language.toLowerCase()}
        </div>
      ) : null}
      <pre
        style={{
          margin: 0,
          padding: language ? "3px 10px 9px" : "9px 10px 9px",
          // Wrapped blocks (question surfaces) show every character: the user
          // approves exactly the command text on screen, never a clipped prefix.
          overflowX: wrapCodeBlocks ? "visible" : "auto",
          whiteSpace: wrapCodeBlocks ? "pre-wrap" : "pre",
          overflowWrap: wrapCodeBlocks ? "anywhere" : "normal",
          fontFamily: fontStacks.mono,
          fontSize: proseMatchedSize(chatFontSize),
          lineHeight: CODE_LINE_HEIGHT_RATIO,
          color: palette.ink
        }}
      >
        {runs ? (
          <code style={{ fontFamily: fontStacks.mono, fontSize: proseMatchedSize(chatFontSize) }}>
            {runs.map((run, index) => (
              <span
                key={index}
                style={{
                  color: run.color,
                  fontStyle: run.italic ? "italic" : undefined,
                  fontWeight: run.bold ? weights.bold : undefined
                }}
              >
                {run.text}
              </span>
            ))}
          </code>
        ) : (
          <PreScope>{children}</PreScope>
        )}
      </pre>
      <button
        type="button"
        aria-label={copied ? uiText("chat.common.copied") : uiText("chat.markdown.copyCode")}
        onClick={copy}
        style={{
          position: "absolute",
          top: 6,
          insetInlineEnd: 6,
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          padding: "4px 6px",
          borderRadius: radii.inlineCode,
          background: palette.panelMuted,
          color: copied ? palette.success : palette.inkMuted,
          ...sizeStyle("badge", "medium"),
          opacity: hovering || copied ? 1 : 0,
          transition: `opacity ${motion.quick}`
        }}
      >
        <span style={{ position: "relative", display: "inline-flex" }}>
          <CrossFade id={copied ? "check" : "copy"}>
            <PhosphorGlyph id={copied ? "check" : "copy"} size={iconSizes.tiny} />
          </CrossFade>
        </span>
        {copied ? uiText("chat.common.copiedBang") : null}
      </button>
    </div>
  );
}
