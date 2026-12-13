/**
 * Bottom terminal drawer body — Swift `BottomTerminalPanel` + `TerminalTabStore`:
 * a 36 pt tab strip ("shell N" pills with close ×, "+" for a new tab,
 * close-drawer button) over one `TerminalSession` (xterm.js on the user's
 * login shell) per tab. Hidden tabs stay mounted so their shells keep
 * streaming, and closing a tab kills its shell. Tab numbering and activation
 * live in `terminal-tabs.ts`.
 */

import type { JSX } from "react";
import { useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, type ThemeMode, iconSizes } from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { TabPill } from "../../ui/primitives/TabPill.js";
import { ToolbarButton, ToolbarSeparator } from "../../ui/primitives/ToolbarButton.js";
import { TerminalSession } from "./TerminalSession.js";
import {
  addTerminalTab,
  closeTerminalTab,
  initialTerminalTabs,
  selectTerminalTab,
  terminalTabLabel
} from "./terminal-tabs.js";
import { HorizontalStrip } from "../../ui/primitives/HorizontalStrip.js";

/** The runtime's terminal lane: one interactive login shell per tab. */
export interface TerminalTaskApi {
  start(size: { cols: number; rows: number }): Promise<{ taskId: string }>;
  /** Holds up to `waitMs` for output past `offset`, or for the shell to exit. */
  read(
    taskId: string,
    offset: number,
    waitMs: number
  ): Promise<{
    status: string;
    /** Raw terminal bytes, escape sequences intact. */
    output: string;
    exitCode: number | null;
    /** Absolute offset for the next read; absent on an older runtime. */
    nextOffset?: number;
  }>;
  kill(taskId: string): Promise<void>;
  resize(taskId: string, cols: number, rows: number): Promise<void>;
  /** Raw key input, no newline added; false when the shell no longer reads. */
  write(taskId: string, input: string): Promise<boolean>;
}

export interface TerminalPanelProps {
  mode: ThemeMode;
  /** Hides the drawer (Swift header close button). */
  onClose?: () => void;
  taskApi: TerminalTaskApi;
  /** Identity of the ready runtime connection; null until one is ready (shells wait for it). */
  connectionKey: string | null;
}

export function TerminalPanel({
  mode,
  onClose,
  taskApi,
  connectionKey
}: TerminalPanelProps): JSX.Element {
  const palette = paletteFor(mode);
  const [state, setState] = useState(initialTerminalTabs);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        height: "100%",
        background: palette.sidebarBackground
      }}
    >
      {/* Header (Swift `BottomTerminalPanel.header`): the tab strip is the pane header's title. */}
      <PaneHeader
        mode={mode}
        divider="section"
        actions={
          <>
            <ToolbarButton
              mode={mode}
              label={uiText("inspector.terminal.newTab")}
              glyph="plus"
              onClick={() => setState(addTerminalTab)}
            />
            {onClose ? (
              <>
                <ToolbarSeparator mode={mode} />
                <ToolbarButton
                  mode={mode}
                  label={uiText("inspector.terminal.close")}
                  glyph="x"
                  onClick={onClose}
                />
              </>
            ) : null}
          </>
        }
      >
        <HorizontalStrip
          role="tablist"
          aria-label={uiText("inspector.terminal.tabs")}
          gap={4}
          style={{ flex: 1, minWidth: 0 }}
        >
          {state.tabs.map((tab) => (
            <TabPill
              key={tab.id}
              mode={mode}
              label={terminalTabLabel(tab.index)}
              active={tab.id === state.activeId}
              onSelect={() => setState((prev) => selectTerminalTab(prev, tab.id))}
              onClose={() => setState((prev) => closeTerminalTab(prev, tab.id))}
              leading={<PhosphorGlyph id="terminal" size={iconSizes.tiny} />}
            />
          ))}
        </HorizontalStrip>
      </PaneHeader>
      {state.tabs.map((tab) => (
        <TerminalSession
          key={tab.id}
          mode={mode}
          visible={tab.id === state.activeId}
          taskApi={taskApi}
          connectionKey={connectionKey}
        />
      ))}
    </div>
  );
}
