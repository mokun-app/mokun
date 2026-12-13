/**
 * The DevTools drawer: the active tab's console and network for people, laid
 * over the lower part of the page (absolute inside the page area, so the page
 * keeps its size and no resize reaches the runtime). Every row can go to the
 * chat as a reference; "Attach error to chat" sends the newest error. Mounted
 * only while open, so it asks the runtime only then. Events stop here: nothing
 * reaches the page underneath, except the drawer's own shortcut.
 */

import { useEffect, useRef, useState, type JSX, type SyntheticEvent } from "react";
import { newestErrorRow, type DevtoolsList } from "../../domain/browser-devtools.js";
import { isDevtoolsChord } from "../../domain/browser-pane-keys.js";
import { Divider } from "../../ui/primitives/Divider.js";
import { elevation, layers, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import type { BrowserPanePort } from "./browser-pane-port.js";
import { BrowserDevtoolsHeader } from "./BrowserDevtoolsHeader.js";
import { ConsoleRow, NetworkRow } from "./BrowserDevtoolsRows.js";
import { useBrowserDevtools } from "./use-browser-devtools.js";

/**
 * Height of the drawer over the page.
 * @provenance design
 */
export const DEVTOOLS_DRAWER_HEIGHT = 186;

export interface BrowserDevtoolsDrawerProps {
  mode: ThemeMode;
  port: Pick<BrowserPanePort, "devtools">;
  sessionId: string | null;
  /** Active tab of the pane. */
  tabId: string | undefined;
  /** `BrowserPaneView.logRevision`: a new value means the log changed. */
  logRevision: number;
  onPickRow: (row: { list: DevtoolsList; seq: number; tabId?: string }) => void;
  onClose: () => void;
}

const stop = (event: SyntheticEvent): void => event.stopPropagation();

export function BrowserDevtoolsDrawer({
  mode,
  port,
  sessionId,
  tabId,
  logRevision,
  onPickRow,
  onClose
}: BrowserDevtoolsDrawerProps): JSX.Element {
  const palette = paletteFor(mode);
  const [tab, setTab] = useState<DevtoolsList>("console");
  const { logs, error } = useBrowserDevtools(port, sessionId, tabId, logRevision);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowCount = tab === "console" ? logs?.console.rows.length : logs?.network.rows.length;
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [rowCount, tab]);

  const attach = (list: DevtoolsList, seq: number): void =>
    onPickRow({ list, seq, ...(tabId ? { tabId } : {}) });
  const newest = logs ? newestErrorRow(logs) : null;
  const consoleRows = logs?.console.rows ?? [];
  const networkRows = logs?.network.rows ?? [];
  const empty = tab === "console" ? consoleRows.length === 0 : networkRows.length === 0;

  return (
    <div
      role="region"
      aria-label={uiText("browser.devtools.title")}
      onPointerDown={stop}
      onPointerMove={stop}
      onPointerUp={stop}
      onPointerCancel={stop}
      onMouseDown={stop}
      onWheel={stop}
      onCopy={stop}
      onCut={stop}
      onPaste={stop}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
        if (event.key === "Escape" || !isDevtoolsChord(event)) event.stopPropagation();
      }}
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: DEVTOOLS_DRAWER_HEIGHT,
        maxHeight: "70%",
        zIndex: layers.raised,
        display: "flex",
        flexDirection: "column",
        background: palette.panelBackground,
        boxShadow: elevation("popover")
      }}
    >
      <Divider mode={mode} strength="section" />
      <BrowserDevtoolsHeader
        mode={mode}
        tab={tab}
        logs={logs}
        onTab={setTab}
        onAttachError={newest ? () => attach(newest.list, newest.seq) : null}
        onClose={onClose}
      />
      <Divider mode={mode} />
      <div ref={listRef} role="list" style={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
        {error && !logs ? (
          <div style={{ padding: 12, color: palette.danger, ...sizeStyle("caption") }}>{error}</div>
        ) : empty ? (
          <div style={{ padding: 12, color: palette.inkMuted, ...sizeStyle("caption") }}>
            {tab === "console"
              ? uiText("browser.devtools.emptyConsole")
              : uiText("browser.devtools.emptyNetwork")}
          </div>
        ) : tab === "console" ? (
          consoleRows.map((row) => (
            <ConsoleRow
              key={row.seq}
              mode={mode}
              row={row}
              onToChat={() => attach("console", row.seq)}
            />
          ))
        ) : (
          networkRows.map((row) => (
            <NetworkRow
              key={row.seq}
              mode={mode}
              row={row}
              onToChat={() => attach("network", row.seq)}
            />
          ))
        )}
      </div>
    </div>
  );
}
