/**
 * Window-level titlebar chrome over the shared band above the shell cards (Swift
 * `ContentView` overlays): leading window controls / app menu / sidebar toggle, the mode
 * switch centered on the window and, trailing, the companion switch (only while the companion
 * is exclusive) left of one "view" group capsule — browser (dot while the agent has a page open
 * and the pane is closed), terminal (code surface), inspector — plus the compact popovers.
 * The overlay itself is click-through so the columns' drag regions
 * (`data-tauri-drag-region`) keep moving the window.
 *
 * Placement by platform (capability plane, never sniffed here):
 *   macOS   traffic lights at x 16 · sidebar.leading at x 86 · toggle right 12
 *   Windows app menu button at x 8 · toggles left of flush 46×32 caption buttons
 *   Linux   toggles + primary menu, then libadwaita controls right 12
 */

import type { CSSProperties, JSX, ReactNode, Ref } from "react";
import { cloneElement, isValidElement, memo, useRef } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import {
  SHELL_METRICS,
  type ShellCompanionFocus,
  type ShellLayout
} from "../../application/derived/shell-layout.js";
import type { AppCommand, AppMenuSection } from "../../application/app-menu-model.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  type ThemeMode,
  radii,
  layers,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { AppMenu } from "./AppMenu.js";
import { CHROME_BUTTON, CompactPanels, type CompactPanelsState } from "./CompactPanels.js";
import { TitlebarViewGroup, type ViewGroupSegment } from "./TitlebarViewGroup.js";
import { WindowControls } from "./WindowControls.js";
import { uiText } from "../../i18n/ui-text.js";
import { modeRailSegmentStyle, modeRailStyle } from "./mode-rail.js";
import { SurfaceModeSwitcher } from "./SurfaceModeSwitcher.js";
import { useTitlebarFit } from "./use-titlebar-fit.js";
import { useWindowSystemMenu } from "./use-window-system-menu.js";
import { useRadioRoving } from "../design/use-radio-roving.js";

/** The exclusive companion switch (shown only when chat + companion cannot split). */
export interface ChromeCompanionSwitch {
  kind: "canvas" | "editor" | "browser" | "changes";
  focus: ShellCompanionFocus;
  onFocus: (focus: ShellCompanionFocus) => void;
}

export interface WindowChromeProps {
  mode: ThemeMode;
  platform: DesktopPlatform;
  layout: ShellLayout;
  panels: CompactPanelsState;
  /** Surface supports an inspector column (Swift `capabilities.showsInspector`). */
  inspectorAvailable: boolean;
  sidebar: ReactNode;
  inspector: ReactNode;
  /** Clamped column widths for the compact popovers. */
  sidebarWidth: number;
  inspectorWidth: number;
  /** Width of the inspector rail column (0 without a rail): the popover anchors to it. */
  railWidth: number;
  /** Bottom terminal toggle (code surface only; omitted elsewhere). */
  terminal?: { open: boolean; onToggle: () => void } | undefined;
  /** Browser pane toggle; `active` = the conversation has a page open. */
  browser?: { open: boolean; active: boolean; onToggle: () => void } | undefined;
  companionSwitch?: ChromeCompanionSwitch | undefined;
  /**
   * Chat / Code mode switch, centered on the window — never on a column, so
   * opening the sidebar, inspector or a companion does not move it.
   */
  modeSwitch?: ReactNode;
  menuSections: AppMenuSection[];
  onCommand: (command: AppCommand) => void;
}

function ChromeIconButton({
  label,
  glyph,
  mirrored,
  expanded,
  pressed,
  color,
  onClick,
  buttonRef,
  style
}: {
  label: string;
  glyph: string;
  mirrored?: boolean;
  expanded?: boolean;
  pressed?: boolean;
  color: string;
  onClick: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
  style?: CSSProperties;
}): JSX.Element {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      aria-pressed={pressed}
      title={label}
      className="cx-chrome-btn"
      onClick={onClick}
      style={{
        width: CHROME_BUTTON.width,
        height: CHROME_BUTTON.height,
        borderRadius: radii.toolbarButton,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        color,
        pointerEvents: "auto",
        ...style
      }}
    >
      <span style={{ display: "inline-flex", transform: mirrored ? "scaleX(-1)" : undefined }}>
        <PhosphorGlyph id={glyph} size={iconSizes.toolbar} />
      </span>
    </button>
  );
}

const COMPANION_COPY = {
  editor: { label: () => uiText("shell.chrome.editor"), glyph: "code" },
  browser: { label: () => uiText("shell.chrome.browser"), glyph: "globe" },
  canvas: { label: () => uiText("shell.chrome.canvas"), glyph: "palette" },
  changes: { label: () => uiText("chat.filesChanged.changes"), glyph: "file-text" }
} as const;

function CompanionSwitch({
  mode,
  value,
  iconOnly
}: {
  mode: ThemeMode;
  value: ChromeCompanionSwitch;
  iconOnly: boolean;
}): JSX.Element {
  const roving = useRadioRoving<HTMLDivElement>(true);
  const companion = COMPANION_COPY[value.kind];
  const options: ReadonlyArray<{ id: ShellCompanionFocus; label: string; glyph: string }> = [
    { id: "chat", label: uiText("welcome.spaces.chat.label"), glyph: "chats" },
    { id: "companion", label: companion.label(), glyph: companion.glyph }
  ];
  return (
    <div
      ref={roving.ref}
      onKeyDown={roving.onKeyDown}
      role="radiogroup"
      aria-label={uiText("shell.chrome.companionSwitch")}
      style={{
        display: "flex",
        gap: 2,
        padding: 2,
        height: CHROME_BUTTON.height,
        boxSizing: "border-box",
        borderRadius: radii.row,
        pointerEvents: "auto",
        ...modeRailStyle(mode)
      }}
    >
      {options.map((option) => {
        const active = option.id === value.focus;
        return (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={iconOnly ? option.label : undefined}
            title={iconOnly ? option.label : undefined}
            onClick={() => value.onFocus(option.id)}
            style={{
              padding: iconOnly ? "0 8px" : "0 10px",
              borderRadius: radii.segment,
              ...sizeStyle("caption", "semibold"),
              whiteSpace: "nowrap",
              border: 0,
              ...modeRailSegmentStyle(mode, active)
            }}
          >
            {iconOnly ? <PhosphorGlyph id={option.glyph} size={iconSizes.caption} /> : option.label}
          </button>
        );
      })}
    </div>
  );
}

/** The trailing toggle's name. */
function inspectorToggleLabel(panels: CompactPanelsState): string {
  return panels.inspectorShown
    ? uiText("shell.chrome.hideInspector")
    : uiText("shell.chrome.showInspector");
}

/** The view group's segments, in order: browser, terminal, inspector (the Design tab's page panel toggles in its own bar). */
function viewGroupSegments(
  panels: CompactPanelsState,
  inspectorAvailable: boolean,
  terminal: WindowChromeProps["terminal"],
  browser: WindowChromeProps["browser"]
): ViewGroupSegment[] {
  const segments: ViewGroupSegment[] = [];
  if (browser) {
    segments.push({
      id: "browser",
      label: browser.open
        ? uiText("shell.chrome.hideBrowser")
        : browser.active
          ? uiText("shell.chrome.showBrowserOpen")
          : uiText("shell.chrome.showBrowser"),
      glyph: "globe",
      open: browser.open,
      dot: browser.active && !browser.open,
      onToggle: browser.onToggle
    });
  }
  if (terminal) {
    segments.push({
      id: "terminal",
      label: terminal.open
        ? uiText("shell.chrome.hideTerminal")
        : uiText("shell.chrome.showTerminal"),
      glyph: "terminal-window",
      open: terminal.open,
      onToggle: terminal.onToggle
    });
  }
  if (inspectorAvailable && !panels.pagePanel) {
    segments.push({
      id: "inspector",
      label: inspectorToggleLabel(panels),
      glyph: "sidebar-simple",
      mirrored: true,
      open: panels.inspectorShown,
      onToggle: panels.toggleInspector
    });
  }
  return segments;
}

function ChromeAppMenu(props: {
  mode: ThemeMode;
  platform: DesktopPlatform;
  sections: WindowChromeProps["menuSections"];
  onCommand: WindowChromeProps["onCommand"];
}): JSX.Element {
  return (
    <span style={{ pointerEvents: "auto", display: "inline-flex" }}>
      <AppMenu
        mode={props.mode}
        platform={props.platform}
        sections={props.sections}
        onCommand={props.onCommand}
      />
    </span>
  );
}

/** The mode switch sits centered on the window, whatever the clusters beside it hold. */
function ChromeModeSwitchSlot({ children }: { children: ReactNode }): JSX.Element {
  return (
    <div
      data-mode-switch=""
      style={{
        position: "absolute",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        pointerEvents: "auto"
      }}
    >
      {children}
    </div>
  );
}

function WindowChromeView({
  mode,
  platform,
  layout,
  panels,
  inspectorAvailable,
  sidebar,
  inspector,
  sidebarWidth,
  inspectorWidth,
  railWidth,
  terminal,
  browser,
  companionSwitch,
  modeSwitch,
  menuSections,
  onCommand
}: WindowChromeProps): JSX.Element {
  const palette = paletteFor(mode);
  const sidebarButton = useRef<HTMLButtonElement>(null);
  useWindowSystemMenu(platform);
  const windows = platform === "windows";
  const linux = platform === "linux";
  const height = SHELL_METRICS.titlebarHeight;

  const sidebarRect = sidebarButton.current?.getBoundingClientRect();
  const exclusive = layout.companion.presentation === "exclusive";
  const viewSegments = viewGroupSegments(panels, inspectorAvailable, terminal, browser);
  const { rootRef, fit } = useTitlebarFit(
    `${platform}|${exclusive}|${companionSwitch?.kind ?? ""}|${viewSegments.length}|${Boolean(modeSwitch)}`
  );
  const modeSwitchNode =
    isValidElement<{ iconOnly?: boolean }>(modeSwitch) && modeSwitch.type === SurfaceModeSwitcher
      ? cloneElement(modeSwitch, { iconOnly: fit >= 2 })
      : modeSwitch;

  return (
    <div
      ref={rootRef}
      aria-label={uiText("shell.chrome.label")}
      role="toolbar"
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        height,
        zIndex: layers.chrome,
        pointerEvents: "none"
      }}
    >
      {/* Leading cluster. */}
      <div
        data-chrome-leading=""
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          height,
          display: "flex",
          alignItems: "center",
          gap: 10,
          paddingLeft: windows ? 8 : linux ? 12 : 24
        }}
      >
        {platform === "macos" ? (
          <span style={{ pointerEvents: "auto", display: "inline-flex", marginTop: -1 }}>
            <WindowControls mode={mode} platform={platform} />
          </span>
        ) : null}
        {windows ? (
          <ChromeAppMenu
            mode={mode}
            platform={platform}
            sections={menuSections}
            onCommand={onCommand}
          />
        ) : null}
        <ChromeIconButton
          label={
            layout.showsLeftSidebar
              ? uiText("shell.chrome.hideSidebar")
              : uiText("shell.chrome.showSidebar")
          }
          glyph="sidebar-simple"
          expanded={panels.open === "left"}
          color={palette.inkSecondary}
          onClick={panels.toggleSidebar}
          buttonRef={sidebarButton}
        />
      </div>

      {modeSwitch ? <ChromeModeSwitchSlot>{modeSwitchNode}</ChromeModeSwitchSlot> : null}

      {/* Trailing cluster (visual order left → right; spec order right → left). */}
      <div
        data-chrome-trailing=""
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          height,
          display: "flex",
          alignItems: "center",
          gap: linux ? 6 : 8,
          paddingRight: windows ? 0 : 12
        }}
      >
        {exclusive && companionSwitch ? (
          <CompanionSwitch mode={mode} value={companionSwitch} iconOnly={fit >= 1} />
        ) : null}
        <TitlebarViewGroup mode={mode} segments={viewSegments} />
        {linux ? (
          <ChromeAppMenu
            mode={mode}
            platform={platform}
            sections={menuSections}
            onCommand={onCommand}
          />
        ) : null}
        {platform !== "macos" ? (
          <span
            style={{
              pointerEvents: "auto",
              display: "inline-flex",
              marginLeft: linux ? 8 : windows ? 4 : 0
            }}
          >
            <WindowControls mode={mode} platform={platform} />
          </span>
        ) : null}
      </div>

      <div style={{ pointerEvents: "auto" }}>
        <CompactPanels
          mode={mode}
          state={panels}
          sidebarAnchorX={sidebarRect?.left ?? 86}
          railWidth={railWidth}
          sidebar={sidebar}
          inspector={inspector}
          sidebarAnchorRef={sidebarButton}
          sidebarWidth={sidebarWidth}
          inspectorWidth={inspectorWidth}
        />
      </div>
    </div>
  );
}

export const WindowChrome = memo(WindowChromeView);
