/**
 * The browser pane's page area: the latest screencast frame as an inert
 * `<img>` (aspect-fit, top aligned) and the user's input on it, mapped back
 * to page CSS pixels (`domain/browser-pane.ts`). The area is focusable — a
 * click focuses it, then keys go to the page through a hidden field that also
 * receives IME composition. Pointer moves reach the input pump, which keeps
 * only the latest. The agent shows as `BrowserAgentLayer` (cursor and dock).
 * While the element picker runs the cursor is a crosshair and its hint shows;
 * the area picker lays `BrowserAreaSelect` over the page. Paste, copy
 * and cut arrive as the webview's clipboard events (also from the Edit menu,
 * see `features/shell/document-commands.ts`).
 */

import { useEffect, useRef, useState, type JSX, type ReactNode, type RefObject } from "react";
import {
  fitTopAligned,
  inputViewport,
  showsLaunchpad,
  type BrowserFrameView,
  type FittedImage,
  type BrowserPaneUserInput,
  type BrowserPaneView
} from "../../domain/browser-pane.js";
import type { BrowserShortcut } from "../../domain/browser-pane-keys.js";
import type { PointRect } from "../../domain/browser-pane-pointer.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import { BrowserAgentLayer } from "./BrowserAgentLayer.js";
import { BrowserPickHint } from "./BrowserPickHint.js";
import type { BrowserAgentControls } from "./use-browser-drive.js";
import { BrowserAreaSelect } from "./BrowserAreaSelect.js";
import { newPageInputState, pageInputHandlers } from "./browser-page-input.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserPageViewProps {
  mode: ThemeMode;
  pane: BrowserPaneView | null;
  frame: BrowserFrameView | null;
  pageRef: RefObject<HTMLDivElement | null>;
  /** Element picker active (the runtime draws the highlight into the frame). */
  picking?: boolean;
  /** Drawn over the page (page prompts), with where the frame sits. */
  overlay?: (geometry: {
    fitted: FittedImage;
    viewport: { width: number; height: number };
  }) => ReactNode;
  /** The area picker is on: a drag over the page marks a region. */
  areaPicking?: boolean;
  onArea?: (area: PointRect) => void;
  onInput: (event: BrowserPaneUserInput) => void;
  platform: DesktopPlatform;
  onShortcut: (shortcut: BrowserShortcut) => void;
  /** Escape cancels a running pick; true = it did. */
  onEscape: () => boolean;
  /** When `pane` was received (the agent intent's age counts from it). */
  receivedAt: number;
  /** The DevTools drawer is open: the agent dock sits above it. */
  devtoolsOpen: boolean;
  agentControls: BrowserAgentControls;
  /** Shown while no page is open; the plain empty state when absent. */
  startPage?: ReactNode;
}

const VISUALLY_HIDDEN = {
  position: "absolute",
  width: 1,
  height: 1,
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap"
} as const;

export function BrowserPageView({
  mode,
  pane,
  frame,
  pageRef,
  picking = false,
  areaPicking = false,
  onArea,
  overlay,
  onInput,
  platform,
  onShortcut,
  onEscape,
  receivedAt,
  devtoolsOpen,
  agentControls,
  startPage
}: BrowserPageViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const hint = picking
    ? uiText("browser.page.pickCaption")
    : areaPicking
      ? uiText("browser.chrome.areaCaption")
      : null;
  const inputState = useRef(newPageInputState());
  const fieldRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const el = pageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (): void => setBox({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [pageRef]);

  const viewport = inputViewport(pane, frame);
  // A blank new tab shows the launchpad too; its clicks never reach the empty page.
  const launching = startPage !== undefined && showsLaunchpad(pane);
  const pageFrame = launching ? null : frame;
  const fitted = fitTopAligned(box.width, box.height, viewport.width, viewport.height);
  return (
    <div
      ref={pageRef}
      role="application"
      aria-label={
        pane
          ? uiText("browser.page.label", { title: pane.title || pane.url })
          : uiText("browser.page.fallbackLabel")
      }
      tabIndex={0}
      onContextMenu={(event) => event.preventDefault()}
      data-edit-routing="events"
      aria-describedby="browser-page-hint"
      onFocus={(event) => {
        // The page is a tab stop; typing and composition need an editable element.
        if (event.target === event.currentTarget) fieldRef.current?.focus();
      }}
      {...pageInputHandlers(pageFrame, { pageRef, fitted, viewport }, onInput, {
        state: inputState.current,
        platform,
        onShortcut,
        onEscape
      })}
      style={{
        position: "relative",
        flex: 1,
        minHeight: 0,
        overflow: "hidden",
        cursor: picking || areaPicking ? "crosshair" : undefined,
        touchAction: "none",
        background: palette.windowBackground,
        display: "flex",
        flexDirection: "column"
      }}
    >
      {launching ? (
        startPage
      ) : frame ? (
        <img
          src={frame.src}
          alt=""
          draggable={false}
          style={{
            position: "absolute",
            left: fitted.left,
            top: fitted.top,
            width: fitted.width,
            height: fitted.height,
            userSelect: "none",
            pointerEvents: "none"
          }}
        />
      ) : (
        <EmptyState
          mode={mode}
          glyph="globe"
          title={pane ? uiText("browser.page.loading") : uiText("browser.page.empty")}
          text={pane ? pane.url : uiText("browser.page.emptyHint")}
        />
      )}
      <BrowserAgentLayer
        mode={mode}
        pane={pane}
        receivedAt={receivedAt}
        fitted={fitted}
        viewport={viewport}
        box={box}
        devtoolsOpen={devtoolsOpen}
        controls={agentControls}
      />
      {hint ? <BrowserPickHint mode={mode} text={hint} /> : null}
      {areaPicking && onArea && pageFrame ? (
        <BrowserAreaSelect mode={mode} fitted={fitted} viewport={viewport} onArea={onArea} />
      ) : null}
      <span id="browser-page-hint" style={VISUALLY_HIDDEN}>
        {uiText("browser.chrome.leaveHint")}
      </span>
      <input
        ref={fieldRef}
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        style={{ ...VISUALLY_HIDDEN, left: 0, bottom: 0, opacity: 0 }}
      />
      {overlay?.({ fitted, viewport })}
    </div>
  );
}
