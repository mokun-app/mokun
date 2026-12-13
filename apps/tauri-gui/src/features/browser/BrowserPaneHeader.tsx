/**
 * The pane's single header row: the navigation and page tools on the left
 * (`BrowserNavRow`), then the "…" menu button (workflows, zoom, downloads,
 * sign-ins), full screen and hide. A failed action shows its reason in a line
 * under the row.
 */

import type { JSX, ReactNode, RefObject } from "react";
import { ToolbarButton, ToolbarSeparator } from "../../ui/primitives/ToolbarButton.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { CHROME_ROW } from "../chat/ChatCanvasPane.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

export interface BrowserPaneHeaderProps {
  mode: ThemeMode;
  /** The failure line to show (null: none, or the certificate warning owns it). */
  error: string | null;
  /** The navigation row. */
  nav: ReactNode;
  moreRef: RefObject<HTMLSpanElement | null>;
  menuOpen: boolean;
  /** A workflow recording is running: the "…" button shows it. */
  recording: boolean;
  onMenu: () => void;
  expanded: boolean;
  allowsSplit: boolean;
  onToggleExpanded: (() => void) | undefined;
  onClose: () => void;
}

export function BrowserPaneHeader({
  mode,
  error,
  nav,
  moreRef,
  menuOpen,
  recording,
  onMenu,
  expanded,
  allowsSplit,
  onToggleExpanded,
  onClose
}: BrowserPaneHeaderProps): JSX.Element {
  return (
    <>
      <header style={CHROME_ROW}>
        {nav}
        <div style={{ display: "flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
          <span ref={moreRef} style={{ display: "inline-flex" }}>
            <ToolbarButton
              mode={mode}
              label={uiText("browser.pane.moreActions")}
              glyph="dots-three"
              pressed={recording}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={onMenu}
            />
          </span>
          <ToolbarSeparator mode={mode} />
          {allowsSplit && onToggleExpanded ? (
            <ToolbarButton
              mode={mode}
              {...uiAction("pane.fill", expanded)}
              pressed={expanded}
              onClick={onToggleExpanded}
            />
          ) : null}
          <ToolbarButton
            mode={mode}
            label={uiText("browser.pane.hide")}
            glyph="x"
            onClick={onClose}
          />
        </div>
      </header>
      {error ? (
        <InlineError mode={mode} margin="0 12px 6px">
          {error}
        </InlineError>
      ) : null}
    </>
  );
}
