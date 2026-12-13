/**
 * Find in page (`browserPaneFindInPage`): a row under the navigation with the
 * query, the hit count and next / previous. Typing searches after a short
 * pause, Enter and Shift+Enter step, Escape clears the highlight and closes.
 */

import { TextField } from "../../ui/primitives/TextField.js";
import { useEffect, useRef, useState, type JSX } from "react";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { BrowserPanePort } from "./browser-pane-port.js";

/**
 * Pause after the last keystroke before the page is searched.
 * @provenance design
 */
export const FIND_TYPING_PAUSE_MS = 200;

export interface BrowserFindBarProps {
  mode: ThemeMode;
  port: Pick<BrowserPanePort, "findInPage">;
  /** Bumps to focus the field again (Ctrl+F while the bar is open). */
  focusSeq: number;
  onClose: () => void;
}

export function BrowserFindBar({
  mode,
  port,
  focusSeq,
  onClose
}: BrowserFindBarProps): JSX.Element {
  const palette = paletteFor(mode);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ count: number; current: number } | null>(null);
  const fieldRef = useRef<HTMLInputElement | null>(null);
  const searched = useRef("");

  useEffect(() => {
    fieldRef.current?.focus();
    fieldRef.current?.select();
  }, [focusSeq]);

  useEffect(() => {
    if (query === searched.current) return;
    const timer = setTimeout(() => {
      searched.current = query;
      if (!query) {
        setResult(null);
        void port.findInPage("", "clear");
      } else {
        void port.findInPage(query, "next").then(setResult);
      }
    }, FIND_TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [query, port]);

  // Closing the bar removes the highlight from the page.
  useEffect(
    () => () => {
      void port.findInPage("", "clear");
    },
    [port]
  );

  const step = (direction: "next" | "previous"): void => {
    if (query) void port.findInPage(query, direction).then(setResult);
  };
  const status = !query
    ? ""
    : result && result.count > 0
      ? uiText("browser.find.count", { current: result.current, count: result.count })
      : result
        ? uiText("browser.find.none")
        : "";
  return (
    <div
      role="search"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 2,
        padding: "0 10px 8px",
        flexShrink: 0
      }}
    >
      <TextField
        mode={mode}
        size="compact"
        mono
        ref={fieldRef}
        aria-label={uiText("browser.find.label")}
        placeholder={uiText("browser.find.placeholder")}
        spellCheck={false}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            step(event.shiftKey ? "previous" : "next");
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
        style={{ flex: 1, ...sizeStyle("monoCaption") }}
      />
      <span
        role="status"
        style={{ minWidth: 56, padding: "0 6px", ...sizeStyle("caption"), color: palette.inkMuted }}
      >
        {status}
      </span>
      <ToolbarButton
        mode={mode}
        label={uiText("browser.find.previous")}
        glyph="caret-up"
        disabled={!query}
        onClick={() => step("previous")}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("browser.find.next")}
        glyph="caret-down"
        disabled={!query}
        onClick={() => step("next")}
      />
      <ToolbarButton mode={mode} label={uiText("browser.find.close")} glyph="x" onClick={onClose} />
    </div>
  );
}
