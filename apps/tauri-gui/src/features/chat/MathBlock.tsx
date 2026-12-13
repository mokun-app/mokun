/**
 * KaTeX math rendering: `renderToString` → sanitize → inline HTML.
 * Lazily loaded like diagrams; `throwOnError: false` and `trust: false` keep
 * hostile or broken input as inert source instead of executable surprises.
 * The KaTeX stylesheet ships from the pinned package (same asset the repo
 * bundler stages for Swift previews).
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import "katex/dist/katex.min.css";
import { sanitizeMathHtml } from "../../ui/markdown/html-sanitize.js";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface MathBlockProps {
  mode: ThemeMode;
  tex: string;
}

export function MathBlock({ mode, tex }: MathBlockProps): JSX.Element {
  const palette = paletteFor(mode);
  const [html, setHtml] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const token = useRef(0);

  useEffect(() => {
    token.current += 1;
    const current = token.current;
    setHtml(null);
    setFailed(false);
    void import("katex")
      .then(({ default: katex }) => {
        if (token.current !== current) return;
        const raw = katex.renderToString(tex, {
          displayMode: true,
          throwOnError: false,
          trust: false
        });
        const clean = sanitizeMathHtml(raw);
        if (!clean || clean.includes("katex-error")) setFailed(true);
        else setHtml(clean);
      })
      .catch(() => {
        if (token.current === current) setFailed(true);
      });
  }, [tex]);

  if (failed || html === null) {
    return (
      <div
        data-code-kind="math"
        style={{
          background: palette.panelBackground,
          border: `1px solid ${palette.borderSoft}`,
          borderRadius: radii.control,
          margin: "8px 0"
        }}
      >
        <div
          style={{
            padding: "4px 10px",
            ...sizeStyle("caption"),
            color: palette.inkMuted,
            borderBottom: `1px solid ${palette.borderSoft}`
          }}
        >
          {failed ? uiText("chat.markdown.mathFailed") : uiText("chat.markdown.math")}
        </div>
        <pre
          style={{
            margin: 0,
            padding: "8px 10px",
            ...sizeStyle("bodySmall"),
            whiteSpace: "pre-wrap"
          }}
        >
          {tex}
        </pre>
      </div>
    );
  }
  return (
    <div
      data-math="katex"
      dangerouslySetInnerHTML={{ __html: html }}
      style={{ margin: "8px 0", overflowX: "auto", color: palette.ink }}
    />
  );
}
