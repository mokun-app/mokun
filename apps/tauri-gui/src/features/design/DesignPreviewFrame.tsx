/**
 * The Design preview's page, native (round "native preview"): an iframe in
 * the app webview, served by Rust's `mokun-design:` scheme (the runtime's
 * `?view=design` route behind the token — `src-tauri/src/design_preview.rs`).
 * The frame is `sandbox="allow-scripts allow-modals allow-forms"`: an opaque
 * origin (never `allow-same-origin`), no Tauri IPC, no popups, no top
 * navigation; the scheme sets the same sandbox on every answer. A
 * prototype's `alert` / `confirm` / `prompt` show the webview's own dialogs
 * (WebView2, WebKitGTK; the macOS dev build's WKWebView has no dialog
 * delegate in wry, so they stay silent there), its forms fire `submit` (a
 * real submission stays refused by the runtime's `form-action 'none'`), and
 * file inputs open the webview's picker without any token. Scrolling, hover and clicks happen in the page itself — nothing
 * streams, nothing round-trips.
 *
 * The page agent and this host talk only by `postMessage`
 * (`@mokun/runtime/design-preview-agent`): a message counts only when its
 * source is this frame's window, and its content is decoded as untrusted data.
 *
 * A load never blanks the view: the next document loads in a second iframe
 * underneath the one on screen and takes its place once the page agent says
 * `ready` (or the document finished loading), fading in over the old one, so
 * the reader keeps seeing the page until the next one is up — no white frame
 * between two loads, in either theme. Only the newest document speaks for the
 * page and receives the host's messages; the first load of a view has nothing
 * to keep and appears when up (`onUp` tells the pane, which holds the
 * generating stage over the frame until then).
 *
 * Devices and zoom are presentation (`designFrameLayout`): the iframe gets
 * the layout size and is drawn with a CSS `transform` inside a scroll box.
 * The overlay (the select card) is drawn in the drawn page's coordinates.
 */

import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type ReactNode
} from "react";
import type {
  DesignPreviewAgentMessage,
  DesignPreviewHostMessage
} from "@mokun/runtime/design-preview-agent";
import {
  designFrameLayout,
  type DesignDevice,
  type DesignFrameLayout,
  type DesignZoom
} from "../../domain/design-zoom.js";
import {
  motion,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { useFrameStack, type FrameFocusWish } from "./use-design-frame-stack.js";

/** Sends a host message into the frame; a no-op while no page is loaded. */
export type DesignFramePoster = (message: DesignPreviewHostMessage) => void;

/** Where the drawn page sits inside the overlay layer, and its CSS viewport. */
export interface DesignFrameGeometry {
  fitted: { left: number; top: number; width: number; height: number };
  viewport: { width: number; height: number };
}

export interface DesignPreviewFrameProps {
  mode: ThemeMode;
  /** The staged `mokun-design:` URL (with its version / reload query); null: nothing yet. */
  src: string | null;
  title: string;
  device: DesignDevice;
  zoom: DesignZoom;
  /** A select mode is on: the caption says how to pick and how to leave. */
  picking: boolean;
  /** The frame shows the page Mokun is still writing: a badge says so. */
  drafting?: boolean;
  onAgentMessage: (message: DesignPreviewAgentMessage) => void;
  /** The poster for the mounted frame, null when it unmounts. */
  onPoster: (post: DesignFramePoster | null) => void;
  /** The layout the slot gives the page now (markup renders at this size). */
  onLayout?: (layout: DesignFrameLayout) => void;
  overlay?: ((geometry: DesignFrameGeometry) => ReactNode) | null;
  /** The user opened this viewer: the page takes the keyboard once it is up. */
  focus?: FrameFocusWish | undefined;
  /** A document is on screen (true) or none is up yet / the frame closed (false). */
  onUp?: ((up: boolean) => void) | undefined;
  /** The document on screen is the one `src` names, painted (false while a swap still holds the page before). */
  onCurrent?: ((current: boolean) => void) | undefined;
}

/** The sandbox the frame runs in — scripts, page dialogs, form events; never same origin. */
export const DESIGN_FRAME_SANDBOX = "allow-scripts allow-modals allow-forms";

export function DesignPreviewFrame(props: DesignPreviewFrameProps): JSX.Element {
  const { mode, src, device, zoom, onAgentMessage, onPoster, onLayout } = props;
  const palette = paletteFor(mode);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [slot, setSlot] = useState({ width: 0, height: 0 });
  const frames = useFrameStack(src, onAgentMessage, onPoster, props.focus);
  const up = frames.front !== null;
  const { onUp } = props;
  useEffect(() => {
    onUp?.(up);
    return () => onUp?.(false);
  }, [onUp, up]);
  const current = src !== null && frames.front === src;
  const { onCurrent } = props;
  useEffect(() => {
    onCurrent?.(current);
    return () => onCurrent?.(false);
  }, [onCurrent, current]);

  // Measured before the first paint: the page is laid out at its real size from the start.
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = (): void => setSlot({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const layout = useMemo(
    () => designFrameLayout(device, zoom, slot),
    [device, zoom, slot.width, slot.height]
  );
  useEffect(() => onLayout?.(layout), [onLayout, layout]);

  const drawnWidth = layout.width * layout.scale;
  const drawnHeight = layout.height * layout.scale;
  const left = Math.max(0, (slot.width - drawnWidth) / 2);
  const geometry: DesignFrameGeometry = {
    fitted: { left: 0, top: 0, width: drawnWidth, height: drawnHeight },
    viewport: { width: layout.width, height: layout.height }
  };

  return (
    <div style={{ position: "relative", flex: 1, minHeight: 0, display: "flex" }}>
      <div
        ref={boxRef}
        data-design-frame-box=""
        style={{
          position: "absolute",
          inset: 0,
          overflow: "auto",
          background: palette.windowBackground
        }}
      >
        {frames.stack.length > 0 ? (
          <div
            style={{
              position: "relative",
              width: drawnWidth,
              height: drawnHeight,
              marginLeft: left
            }}
          >
            {frames.stack.map((at) => {
              // The loading document sits underneath the one on screen, which stays until it is up;
              // the one it replaced stays under it while it fades in.
              const hidden = at !== frames.front;
              const fading = frames.leaving !== null && at === frames.front;
              return (
                <iframe
                  key={at}
                  ref={(element) => frames.register(at, element)}
                  src={at}
                  title={props.title}
                  sandbox={DESIGN_FRAME_SANDBOX}
                  referrerPolicy="no-referrer"
                  aria-hidden={hidden || undefined}
                  tabIndex={hidden ? -1 : undefined}
                  onLoad={() => frames.loaded(at)}
                  style={{
                    position: "absolute",
                    left: 0,
                    top: 0,
                    width: layout.width,
                    height: layout.height,
                    border: 0,
                    background: "#ffffff",
                    opacity: at === frames.front || at === frames.leaving ? undefined : 0,
                    zIndex: at === frames.front ? 1 : 0,
                    transition: fading ? `opacity ${motion.fade}` : undefined,
                    pointerEvents: hidden ? "none" : undefined,
                    transform: layout.scale === 1 ? undefined : `scale(${layout.scale})`,
                    transformOrigin: "0 0"
                  }}
                />
              );
            })}
            {props.overlay?.(geometry)}
          </div>
        ) : null}
      </div>
      {props.drafting ? <FrameBadge mode={mode} text={uiText("design.draft.badge")} /> : null}
      {props.picking ? (
        <FrameBadge mode={mode} text={uiText("design.frame.pickCaption")} caption />
      ) : null}
    </div>
  );
}

/** A pill over the page: the draft badge (top left) or the pick caption (bottom centre). */
function FrameBadge(props: { mode: ThemeMode; text: string; caption?: boolean }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <div
      role="status"
      className="cx-fade-in"
      style={{
        position: "absolute",
        ...(props.caption
          ? {
              left: "50%",
              bottom: 12,
              transform: "translateX(-50%)",
              maxWidth: "calc(100% - 32px)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }
          : { left: 12, top: 12 }),
        padding: "4px 10px",
        borderRadius: radii.cluster,
        background: withAlpha(palette.panelBackground, 0.94),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        color: palette.inkSecondary,
        ...sizeStyle("caption", "semibold"),
        pointerEvents: "none"
      }}
    >
      {props.text}
    </div>
  );
}
