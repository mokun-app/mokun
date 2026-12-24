/**
 * Settings as one centered dialog over the dimmed,
 * blurred shell — replica of Swift `ShellModalHost` and its shared chrome
 * (`ShellModal.swift`): `ShellModalSidebar` (optional search accessory, groups
 * of rows), `PageHeader` (the detail title) and `ShellModalCloseButton`. Close paths: ✕, Escape
 * (unless an inner control consumed it), or a click on the backdrop. Geometry
 * comes from `SHELL_MODAL_METRICS` only.
 */

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type JSX,
  type ReactNode
} from "react";
import { createPortal } from "react-dom";
import {
  SHELL_MODAL_METRICS,
  shellModalDetailSize,
  shellModalImageSize,
  shellModalSize
} from "../../application/derived/shell-modal-metrics.js";
import { SHELL_METRICS } from "../../application/derived/shell-layout.js";
import { useDismissable } from "../../ui/accessibility/use-dismissable.js";
import { DRAG_REGION_ATTRIBUTE } from "../../infrastructure/tauri/window-chrome.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { MODAL_BACKDROP, WINDOW_BACKDROP_ATTRIBUTE } from "../../ui/primitives/Dialog.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import { MODAL_SIDEBAR_DENSITIES, type ModalSidebarDensity } from "./modal-sidebar-density.js";
import { SurfaceTransition } from "./SurfaceTransition.js";
import { modalSidebarMetrics } from "../../ui/theme/modal-sidebar-metrics.js";
import {
  controlSizes,
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  opacity,
  selectedRowCardStyle,
  sidebarDerivedColors,
  sizeStyle,
  weights
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

function useWindowSize(): { width: number; height: number } {
  const read = (): { width: number; height: number } =>
    typeof window === "undefined"
      ? { width: 1280, height: 800 }
      : { width: window.innerWidth, height: window.innerHeight };
  const [size, setSize] = useState(read);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = (): void => setSize(read());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

export interface ShellModalHostProps {
  mode: ThemeMode;
  /** Accessible dialog name. */
  label: string;
  /**
   * `detail`: the smaller focused sheet (sub-agent details). `image`: no card —
   * the children are the whole picture area (Swift `drawsCard == false`); a
   * mouse-down on the panel itself, i.e. beside the children, dismisses.
   */
  variant?: "full" | "detail" | "image";
  /** The widest a `full` dialog gets: as wide as its content asks, never a blank strip. */
  maxWidth?: number;
  /** The dialog page: a change fades the new page in (`SurfaceTransition`). */
  pageKey?: string;
  onDismiss: () => void;
  children: ReactNode;
}

export function ShellModalHost({
  mode,
  label,
  variant = "full",
  maxWidth,
  pageKey = "",
  onDismiss,
  children
}: ShellModalHostProps): JSX.Element {
  const palette = paletteFor(mode);
  const viewport = useWindowSize();
  const bare = variant === "image";
  const size =
    variant === "detail"
      ? shellModalDetailSize(viewport.width, viewport.height)
      : bare
        ? shellModalImageSize(viewport.width, viewport.height)
        : shellModalSize(viewport.width, viewport.height, maxWidth);
  const panelRef = useRef<HTMLDivElement | null>(null);

  // Menus and inner dialogs sit higher on the Escape stack and close first.
  useDismissable(panelRef, { onEscape: onDismiss, trapFocus: true });

  // On <body>, as ModalSurface: no ancestor mask or transform clips the fixed scrim.
  return createPortal(
    <div
      // Above the window chrome, below dialogs: a HITL verdict asked mid-run
      // is never hidden behind Settings.
      style={{ position: "fixed", inset: 0, zIndex: layers.overlay, fontFamily: fontStacks.chrome }}
    >
      <div
        aria-hidden="true"
        className="cx-fade-in"
        {...{ [WINDOW_BACKDROP_ATTRIBUTE]: "" }}
        onMouseDown={onDismiss}
        style={{ position: "absolute", inset: 0, ...MODAL_BACKDROP }}
      />
      {/* The window stays draggable by its titlebar strip while a dialog is up. */}
      <div
        aria-hidden="true"
        {...{ [DRAG_REGION_ATTRIBUTE]: "" }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: SHELL_METRICS.titlebarHeight
        }}
      />
      {/* Flex centering: `cx-pop-in` animates `transform`, so the panel carries none. */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          pointerEvents: "none"
        }}
      >
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          tabIndex={-1}
          onMouseDown={
            bare
              ? (event) => {
                  if (event.target === event.currentTarget) onDismiss();
                }
              : undefined
          }
          className="cx-pop-in"
          style={{
            position: "relative",
            pointerEvents: "auto",
            width: size.width,
            height: size.height,
            display: "flex",
            flexDirection: "column",
            color: palette.ink,
            ...(bare
              ? {}
              : {
                  overflow: "hidden",
                  background: palette.windowBackground,
                  borderRadius: SHELL_MODAL_METRICS.cornerRadius,
                  boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.7)}, 0 16px 36px ${withAlpha(palette.shadowInk, 0.26)}`
                })
          }}
        >
          {bare ? (
            children
          ) : (
            <SurfaceTransition transitionKey={pageKey}>{children}</SurfaceTransition>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}

const SidebarDensityContext = createContext<ModalSidebarDensity>("roomy");

/** Swift `ShellModalSidebar`: accessory (search), then scrolling groups of rows set apart by space. */
export function ShellModalSidebar({
  mode,
  label,
  density = "roomy",
  accessory,
  children
}: {
  mode: ThemeMode;
  /** The list's accessible name; nothing on screen repeats it. */
  label: string;
  density?: ModalSidebarDensity;
  accessory?: ReactNode;
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  const { inset, groupGap } = MODAL_SIDEBAR_DENSITIES[density];
  const edge = modalSidebarMetrics.inset;
  return (
    <div
      style={{
        width: SHELL_MODAL_METRICS.sidebarWidth,
        flexShrink: 0,
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        boxSizing: "border-box",
        background: withAlpha(palette.sidebarBackground, opacity.strong),
        boxShadow: `inset -1px 0 0 ${withAlpha(palette.borderSoft, 0.55)}`
      }}
    >
      {accessory ? <div style={{ padding: `${inset}px ${edge}px 0` }}>{accessory}</div> : null}
      <nav
        aria-label={label}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: groupGap,
          padding: `${inset}px ${edge}px`
        }}
      >
        <SidebarDensityContext.Provider value={density}>{children}</SidebarDensityContext.Provider>
      </nav>
    </div>
  );
}

/** One group of the navigation column's rows (Swift `ShellModalSidebarGroup`). */
export function ShellModalSidebarGroup({ children }: { children: ReactNode }): JSX.Element {
  const { rowGap } = MODAL_SIDEBAR_DENSITIES[useContext(SidebarDensityContext)];
  return (
    <div style={{ display: "flex", flexDirection: "column", flexShrink: 0, gap: rowGap }}>
      {children}
    </div>
  );
}

/** The heading of a sidebar group that needs a name (the open project's panes). */
export function ShellModalSidebarGroupLabel({
  mode,
  title
}: {
  mode: ThemeMode;
  title: string;
}): JSX.Element {
  return (
    <span
      title={title}
      data-sidebar-group-label=""
      style={{
        flexShrink: 0,
        padding: `0 ${modalSidebarMetrics.rowInset}px 6px`,
        ...sizeStyle("body", "medium"),
        color: paletteFor(mode).inkMuted,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis"
      }}
    >
      {title}
    </span>
  );
}

/**
 * Swift `ShellModalSidebarRow`: a glyph and a 14 px title in a 36 px row, the
 * main sidebar's raised card on the selected pane, optional hit count.
 */
export function ShellModalSidebarRow({
  mode,
  title,
  glyph,
  selected,
  badgeCount = 0,
  onSelect
}: {
  mode: ThemeMode;
  title: string;
  glyph: string;
  selected: boolean;
  badgeCount?: number;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      aria-current={selected ? "page" : undefined}
      onClick={onSelect}
      className={selected ? undefined : "cx-hover-row"}
      style={{
        display: "flex",
        alignItems: "center",
        gap: modalSidebarMetrics.iconGap,
        flexShrink: 0,
        height: controlSizes.row,
        padding: `0 ${modalSidebarMetrics.rowInset}px`,
        borderRadius: radii.tile,
        textAlign: "start",
        fontFamily: fontStacks.chrome,
        ...sizeStyle("body"),
        fontWeight: selected ? weights.semibold : weights.regular,
        color: palette.ink,
        ...selectedRowCardStyle(sidebarDerivedColors(palette), selected)
      }}
    >
      <span
        style={{
          width: modalSidebarMetrics.iconColumn,
          flexShrink: 0,
          display: "inline-flex",
          justifyContent: "center",
          color: selected ? palette.ink : palette.inkMuted
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.toolbar} />
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {title}
      </span>
      {badgeCount > 0 ? (
        <span
          style={{
            ...sizeStyle("caption", "regular"),
            fontVariantNumeric: "tabular-nums",
            color: palette.inkMuted
          }}
        >
          {badgeCount}
        </span>
      ) : null}
    </button>
  );
}

export function ShellModalCloseButton({
  mode,
  onClose,
  overMedia = false
}: {
  mode: ThemeMode;
  onClose: () => void;
  /** Sits on a picture / the backdrop: a window-colored chip keeps ✕ readable. */
  overMedia?: boolean;
}): JSX.Element {
  return (
    <button
      type="button"
      aria-label={uiText("shell.modal.close")}
      title={uiText("shell.modal.closeHelp")}
      onClick={onClose}
      className="cx-hover-row"
      style={{
        position: "absolute",
        top: 14,
        insetInlineEnd: 16,
        zIndex: layers.content,
        width: 32,
        height: 32,
        borderRadius: radii.tile,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        color: paletteFor(mode).inkSecondary,
        ...(overMedia ? { background: withAlpha(paletteFor(mode).windowBackground, 0.85) } : {})
      }}
    >
      <PhosphorGlyph id="x" size={iconSizes.toolbar} />
    </button>
  );
}

/** Narrow dialogs: the pane list collapses into one menu (Swift `compactPanePicker`). */
export function ShellModalCompactPicker<T extends string>({
  mode,
  label,
  value,
  options,
  onSelect
}: {
  mode: ThemeMode;
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string; glyph: string }>;
  onSelect: (value: T) => void;
}): JSX.Element {
  return (
    <PopupMenuButton
      mode={mode}
      variant="bezel"
      ariaLabel={label}
      options={options}
      value={value}
      onSelect={onSelect}
    />
  );
}
