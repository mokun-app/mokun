/**
 * The browser's tabs under the navigation row — Swift `BrowserTabStrip`:
 * select, close, and `+` for a new tab. Shown while a page is open (closing
 * the last tab ends the page). The tab the agent works in carries an "Agent"
 * badge (`agentTabId`).
 */

import { useEffect, useRef, type JSX } from "react";
import { hostOfUrl } from "../../domain/browser-launchpad.js";
import { browserTabTitle, type BrowserPaneTabView } from "../../domain/browser-pane.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { PageIcon } from "./PageIcon.js";
import { Badge } from "../../ui/primitives/Badge.js";
import { TabPill } from "../../ui/primitives/TabPill.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, type ThemeMode, iconSizes } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { HorizontalStrip } from "../../ui/primitives/HorizontalStrip.js";

export interface BrowserTabStripProps {
  mode: ThemeMode;
  tabs: BrowserPaneTabView[];
  /** The tab the agent works in right now. */
  agentTabId?: string | undefined;
  onSelect: (tab: BrowserPaneTabView) => void;
  onClose: (tab: BrowserPaneTabView) => void;
  onNewTab: () => void;
}

function TabIcon({ mode, tab }: { mode: ThemeMode; tab: BrowserPaneTabView }): JSX.Element {
  const palette = paletteFor(mode);
  const host = hostOfUrl(tab.url);
  if (!tab.favicon && !/^https?:/.test(tab.url)) {
    return (
      <span style={{ color: tab.active ? palette.accent : palette.inkMuted }}>
        <PhosphorGlyph id="globe" size={iconSizes.tiny} />
      </span>
    );
  }
  return (
    <PageIcon
      mode={mode}
      size={iconSizes.toolbar}
      favicon={tab.favicon}
      host={host}
      title={tab.title}
    />
  );
}

export function BrowserTabStrip({
  mode,
  tabs,
  agentTabId,
  onSelect,
  onClose,
  onNewTab
}: BrowserTabStripProps): JSX.Element {
  const listRef = useRef<HTMLDivElement | null>(null);
  const activeId = tabs.find((tab) => tab.active)?.id;

  // The active tab scrolls into view (a popup opens at the end).
  useEffect(() => {
    if (!activeId) return;
    const node = listRef.current?.querySelector<HTMLElement>(
      `[data-tab-id="${CSS.escape(activeId)}"]`
    );
    node?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeId]);

  return (
    <div style={{ display: "flex", alignItems: "center", flexShrink: 0, paddingInlineEnd: 10 }}>
      <HorizontalStrip
        scrollerRef={listRef}
        role="tablist"
        aria-label={uiText("browser.pane.tabs")}
        gap={4}
        style={{ flex: 1, minWidth: 0, padding: "0 10px 6px" }}
      >
        {tabs.map((tab) => (
          <span key={tab.id} data-tab-id={tab.id} style={{ display: "inline-flex" }}>
            <TabPill
              mode={mode}
              label={browserTabTitle(tab)}
              title={tab.url || browserTabTitle(tab)}
              active={tab.active}
              maxLabelWidth={160}
              onSelect={() => onSelect(tab)}
              onClose={() => onClose(tab)}
              leading={
                <>
                  <TabIcon mode={mode} tab={tab} />
                  {tab.id === agentTabId ? (
                    <span data-agent-badge="" style={{ display: "inline-flex" }}>
                      <Badge mode={mode} tone="accent">
                        {uiText("browser.agent.badge")}
                      </Badge>
                    </span>
                  ) : null}
                </>
              }
            />
          </span>
        ))}
      </HorizontalStrip>
      <ToolbarButton
        mode={mode}
        label={uiText("browser.pane.newTab")}
        glyph="plus"
        onClick={onNewTab}
      />
    </div>
  );
}
