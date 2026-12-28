import type { JSX, ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, roleStyle, type ThemeMode } from "../../ui/theme/tokens.js";

const PANE_FRAME = {
  height: "100%",
  minHeight: 0,
  overflowY: "auto",
  /* 32 = Swift `ShellModalMetrics.contentInset`; 4 top / 28 bottom. */
  padding: "4px 32px 28px",
  boxSizing: "border-box"
} as const;

/** Around "Indexed files": a pane with its heading, or bare among other content (`embedded`). */
export function KnowledgeIndexFrame({
  mode,
  embedded,
  children
}: {
  mode: ThemeMode;
  embedded: boolean;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 16,
        ...(embedded ? {} : PANE_FRAME)
      }}
    >
      {embedded ? null : (
        <span
          role="heading"
          aria-level={3}
          style={{ ...roleStyle("heading"), color: paletteFor(mode).ink, flexShrink: 0 }}
        >
          {uiText("settings.index.title")}
        </span>
      )}
      {children}
    </div>
  );
}
