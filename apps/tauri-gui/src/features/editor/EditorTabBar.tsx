/**
 * Editor tab strip (VS Code semantics from `editor-tabs.ts`): italic preview
 * tabs, dirty dot that turns into × on hover, middle-click close,
 * double-click pins, ←/→ roving between tabs, and the tab context menu
 * (`editor-tab-menu.ts`) on right-click / Shift+F10.
 * Look: Swift `EditorTabPill` (`EditorChromeViews.swift`) — rounded 28 px
 * pills in the card header, the active one raised on the muted fill with a
 * soft stroke and an accent file glyph; hover tints, no VS Code dividers.
 */

import { useState, type JSX, type KeyboardEvent } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle,
  weights
} from "../../ui/theme/tokens.js";
import { explorerFileGlyph } from "../inspector/explorer-model.js";
import { isContextMenuKey } from "../inspector/explorer-context-menu.js";
import { editorTabMenuEntries, type TabMenuActions } from "./editor-tab-menu.js";
import { tabCaptions, type EditorTab, type TabsState } from "./editor-tabs.js";
import { paddingBox } from "../../ui/theme/logical-box.js";
import { HorizontalStrip } from "../../ui/primitives/HorizontalStrip.js";

/** A tab's accessible name: its path, marked unsaved and / or preview. */
function tabAriaLabel(tab: EditorTab): string {
  const path = tab.path;
  if (tab.dirty && tab.preview) return uiText("editor.tabs.tabUnsavedPreview", { path });
  if (tab.dirty) return uiText("editor.tabs.tabUnsaved", { path });
  if (tab.preview) return uiText("editor.tabs.tabPreview", { path });
  return path;
}

/** The tooltip: the path, with how to keep a preview tab. */
function tabTitle(tab: EditorTab): string {
  return tab.preview ? uiText("editor.tabs.previewTitle", { path: tab.path }) : tab.path;
}

/** Left / right arrow: activate the neighboring tab (wrapping) and move focus onto it. */
function activateNeighborTab(
  event: KeyboardEvent<HTMLElement>,
  tabs: readonly EditorTab[],
  index: number,
  onActivate: (path: string) => void
): void {
  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
  event.preventDefault();
  const step = event.key === "ArrowRight" ? 1 : -1;
  const next = tabs[(index + step + tabs.length) % tabs.length];
  if (!next) return;
  onActivate(next.path);
  const strip = event.currentTarget.parentElement;
  requestAnimationFrame(() =>
    strip?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
  );
}

export interface EditorTabBarProps {
  mode: ThemeMode;
  tabs: TabsState;
  closeShortcut: string;
  onActivate: (path: string) => void;
  onPin: (path: string) => void;
  menuActions: TabMenuActions;
}

export function EditorTabBar({
  mode,
  tabs,
  closeShortcut,
  onActivate,
  onPin,
  menuActions
}: EditorTabBarProps): JSX.Element {
  const palette = paletteFor(mode);
  const [menu, setMenu] = useState<{
    path: string;
    x: number;
    y: number;
    keyboard: boolean;
  } | null>(null);
  const captions = tabCaptions(tabs.tabs.map((tab) => tab.path));
  const close = (path: string): void => menuActions.close("self", path);

  return (
    <>
      <HorizontalStrip
        role="tablist"
        aria-label={uiText("editor.tabs.label")}
        gap={2}
        style={{
          alignItems: "center",
          height: "100%",
          padding: "0 8px",
          boxSizing: "border-box",
          overflowY: "hidden"
        }}
      >
        {tabs.tabs.map((tab, index) => {
          const active = tab.path === tabs.activePath;
          const caption = captions.get(tab.path) ?? { name: tab.path, hint: "" };
          const deleted = tab.disk === "deleted";
          return (
            <div
              key={tab.path}
              role="tab"
              aria-selected={active}
              aria-label={tabAriaLabel(tab)}
              title={tabTitle(tab)}
              tabIndex={active ? 0 : -1}
              data-dirty={tab.dirty ? "true" : undefined}
              className="cx-editor-tab cx-hover-row"
              onClick={() => onActivate(tab.path)}
              onDoubleClick={() => onPin(tab.path)}
              onAuxClick={(event) => {
                if (event.button === 1) {
                  event.preventDefault();
                  close(tab.path);
                }
              }}
              onMouseDown={(event) => {
                // Middle-click must not start autoscroll.
                if (event.button === 1) event.preventDefault();
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                setMenu({ path: tab.path, x: event.clientX, y: event.clientY, keyboard: false });
              }}
              onKeyDown={(event) => {
                if (isContextMenuKey(event)) {
                  event.preventDefault();
                  const rect = event.currentTarget.getBoundingClientRect();
                  setMenu({ path: tab.path, x: rect.left + 12, y: rect.bottom, keyboard: true });
                  return;
                }
                activateNeighborTab(event, tabs.tabs, index, onActivate);
              }}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                height: 32,
                ...paddingBox("0", "10px", "6px"),
                boxSizing: "border-box",
                maxWidth: 240,
                flexShrink: 0,
                cursor: "default",
                borderRadius: radii.row,
                // Inactive tabs leave the fill to `.cx-hover-row` (inline wins over :hover).
                background: active ? withAlpha(palette.panelMuted, 0.8) : undefined,
                border: `1px solid ${active ? withAlpha(palette.borderSoft, 0.9) : "transparent"}`,
                color: active ? palette.ink : palette.inkSecondary,
                outlineOffset: -2
              }}
            >
              <span
                aria-hidden="true"
                style={{
                  display: "inline-flex",
                  color: active ? palette.accent : palette.inkMuted
                }}
              >
                <PhosphorGlyph id={explorerFileGlyph(caption.name)} size={iconSizes.caption} />
              </span>
              <span
                style={{
                  ...sizeStyle("bodySmall"),
                  fontWeight: active ? weights.semibold : weights.medium,
                  fontStyle: tab.preview ? "italic" : "normal",
                  textDecoration: deleted ? "line-through" : "none",
                  color: deleted ? palette.danger : undefined,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap"
                }}
              >
                {caption.name}
              </span>
              {caption.hint ? (
                <span
                  style={{
                    ...sizeStyle("caption"),
                    color: palette.inkMuted,
                    fontFamily: fontStacks.chrome,
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    minWidth: 0
                  }}
                >
                  {caption.hint}
                </span>
              ) : null}
              <button
                type="button"
                tabIndex={-1}
                aria-label={uiText("editor.tabs.close", { name: caption.name })}
                title={
                  tab.dirty
                    ? uiText("editor.tabs.closeUnsaved")
                    : uiText("editor.tabs.closeShortcut", { shortcut: closeShortcut })
                }
                className="cx-tab-close"
                onClick={(event) => {
                  event.stopPropagation();
                  close(tab.path);
                }}
                style={{
                  width: 16,
                  height: 16,
                  flexShrink: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: radii.segment,
                  color: palette.inkMuted
                }}
              >
                {tab.dirty ? (
                  <span
                    className="cx-tab-dot"
                    aria-hidden="true"
                    style={{ width: 7, height: 7, borderRadius: "50%", background: palette.accent }}
                  />
                ) : null}
                <span className="cx-tab-x" aria-hidden="true" style={{ display: "inline-flex" }}>
                  <PhosphorGlyph id="x" size={iconSizes.chevron} />
                </span>
              </button>
            </div>
          );
        })}
      </HorizontalStrip>
      {/* Outside the strip: its edge-fade mask would clip the menu. */}
      {menu ? (
        <ContextMenu
          mode={mode}
          label={uiText("editor.tabs.menu", { path: menu.path })}
          x={menu.x}
          y={menu.y}
          initialFocus={menu.keyboard ? "first" : "none"}
          onClose={() => setMenu(null)}
          entries={editorTabMenuEntries(tabs, menu.path, closeShortcut, menuActions)}
        />
      ) : null}
    </>
  );
}
