/**
 * Bottom terminal drawer body — Swift `BottomTerminalPanel`: a 36 pt tab strip
 * (folder-named pills with close ×, "+" for a new tab, close-drawer button) over
 * the tabs' screens. The tabs and their shells live in the app's
 * `TerminalTabStore`, so this view going away ends nothing; the close × does.
 */

import type { JSX } from "react";
import { useEffect, useSyncExternalStore } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, type ThemeMode, iconSizes } from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { Spinner } from "../../ui/primitives/Spinner.js";
import { TabPill } from "../../ui/primitives/TabPill.js";
import { ToolbarButton, ToolbarSeparator } from "../../ui/primitives/ToolbarButton.js";
import { TerminalSession } from "./TerminalSession.js";
import type { TerminalTabStore } from "./terminal-store.js";
import { terminalTabLabel, type TerminalTab } from "./terminal-tabs.js";
import { HorizontalStrip } from "../../ui/primitives/HorizontalStrip.js";

export interface TerminalPanelProps {
  mode: ThemeMode;
  /** Hides the drawer (Swift header close button). */
  onClose?: () => void;
  store: TerminalTabStore;
  /** The code project whose runtime is ready in the window; null otherwise. */
  project: string | null;
  /** The drawer is open; a closed one opens no tab. */
  visible: boolean;
  /** Hands selected text to the chat. */
  onAddToChat?: ((file: File) => void) | undefined;
}

function HideDrawerButton({
  mode,
  onClose
}: {
  mode: ThemeMode;
  onClose: () => void;
}): JSX.Element {
  return (
    <>
      <ToolbarSeparator mode={mode} />
      <ToolbarButton
        mode={mode}
        label={uiText("inspector.terminal.close")}
        glyph="x"
        onClick={onClose}
      />
    </>
  );
}

function TerminalTabPill({
  mode,
  tab,
  active,
  store,
  onLastClosed
}: {
  mode: ThemeMode;
  tab: TerminalTab;
  active: boolean;
  store: TerminalTabStore;
  onLastClosed: (() => void) | undefined;
}): JSX.Element {
  return (
    <TabPill
      mode={mode}
      label={terminalTabLabel(tab)}
      title={tab.root}
      active={active}
      onSelect={() => store.select(tab.id)}
      onClose={() => {
        store.close(tab.id);
        if (store.getSnapshot().tabs.length === 0) onLastClosed?.();
      }}
      leading={
        store.shell(tab.id)?.phase === "starting" ? (
          <Spinner />
        ) : (
          <PhosphorGlyph id="terminal" size={iconSizes.tiny} />
        )
      }
    />
  );
}

export function TerminalPanel({
  mode,
  onClose,
  store,
  project,
  visible,
  onAddToChat
}: TerminalPanelProps): JSX.Element {
  const palette = paletteFor(mode);
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);

  useEffect(() => {
    store.serve(project);
    if (visible && project) store.show(project);
  }, [store, visible, project]);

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
              disabled={project === null}
              onClick={() => {
                if (project) store.add(project);
              }}
            />
            {onClose ? <HideDrawerButton mode={mode} onClose={onClose} /> : null}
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
            <TerminalTabPill
              key={tab.id}
              mode={mode}
              tab={tab}
              active={tab.id === state.activeId}
              store={store}
              onLastClosed={onClose}
            />
          ))}
        </HorizontalStrip>
      </PaneHeader>
      {state.tabs.map((tab) => {
        const shell = store.shell(tab.id);
        return shell ? (
          <TerminalSession
            key={tab.id}
            mode={mode}
            visible={tab.id === state.activeId}
            shell={shell}
            project={project}
            onAddToChat={onAddToChat}
          />
        ) : null;
      })}
    </div>
  );
}
