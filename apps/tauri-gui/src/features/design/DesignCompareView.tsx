/**
 * Two versions of a design side by side, over the preview's page area: the
 * same device and zoom, each with its name and "Continue with this one". Where
 * two pages would both be narrower than a phone, one shows at a time with an
 * A | B switch; both stay loaded, so the switch keeps the scroll position.
 * While it is up, what it covers takes no clicks or keys.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import {
  DESIGN_DEVICE_SIZES,
  type DesignDevice,
  type DesignZoom
} from "../../domain/design-zoom.js";
import { modeChord } from "../../app/use-design-mode-shortcut.js";
import { takesText } from "../../app/use-design-history-shortcut.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { Button } from "../../ui/primitives/Button.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import { layers, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { DesignPreviewFrame, type DesignPreviewFrameProps } from "./DesignPreviewFrame.js";
import type { CompareSide } from "./design-compare-sync.js";

export interface DesignCompareColumn {
  name: string;
  frame: Pick<DesignPreviewFrameProps, "src" | "onAgentMessage" | "onPoster">;
  /** Why this page cannot be shown; null while it can. */
  error: string | null;
  onReload: () => void;
  onContinue: () => void;
}

export interface DesignCompareViewProps {
  mode: ThemeMode;
  device: DesignDevice;
  zoom: DesignZoom;
  a: DesignCompareColumn;
  b: DesignCompareColumn;
  /** A run is going: combining (a new run) waits, with this reason. */
  combineWaits: string | null;
  onCombine: () => void;
  onClose: () => void;
}

/** Below this width two columns are each narrower than the narrowest screen a page is made for. */
export const compareShowsBoth = (width: number | null): boolean =>
  width === null || width >= 2 * DESIGN_DEVICE_SIZES.phone.width;

/** The covered page takes nothing, and the mode keys have no page to act on. */
function useCover(root: { current: HTMLElement | null }): void {
  useEffect(() => {
    const own = root.current;
    if (!own) return;
    const covered: Element[] = [];
    for (let at = own.previousElementSibling; at; at = at.previousElementSibling) {
      if (!at.hasAttribute("inert")) covered.push(at);
    }
    for (const element of covered) element.setAttribute("inert", "");
    own.focus();
    const holdModeKeys = (event: KeyboardEvent): void => {
      if (modeChord(event) && !takesText(event.target)) event.preventDefault();
    };
    window.addEventListener("keydown", holdModeKeys, true);
    return () => {
      window.removeEventListener("keydown", holdModeKeys, true);
      for (const element of covered) element.removeAttribute("inert");
    };
  }, [root]);
}

const rowStyle = { display: "flex", alignItems: "center", gap: 8, padding: "6px 12px" } as const;

function Column(props: {
  view: DesignCompareViewProps;
  column: DesignCompareColumn;
  /** Set in the one-page layout: whether this page is the one in front. */
  stacked: { shown: boolean } | null;
}): JSX.Element {
  const { view, column, stacked } = props;
  const palette = paletteFor(view.mode);
  return (
    <section
      aria-label={column.name}
      style={{
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        minHeight: 0,
        ...(stacked
          ? { position: "absolute", inset: 0, visibility: stacked.shown ? "visible" : "hidden" }
          : { flex: 1, borderInlineStart: `1px solid ${palette.borderSoft}` })
      }}
    >
      <div style={rowStyle}>
        <span
          title={column.name}
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            ...sizeStyle("caption", "semibold")
          }}
        >
          {column.name}
        </span>
        <Button mode={view.mode} size="compact" variant="secondary" onClick={column.onContinue}>
          {uiText("design.compare.continueWith")}
        </Button>
      </div>
      {column.error ? (
        <div style={rowStyle}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <InlineError mode={view.mode}>{column.error}</InlineError>
          </div>
          <Button mode={view.mode} size="compact" variant="secondary" onClick={column.onReload}>
            {uiAction("page.reload").label}
          </Button>
        </div>
      ) : null}
      <DesignPreviewFrame
        mode={view.mode}
        {...column.frame}
        title={column.name}
        device={view.device}
        zoom={view.zoom}
        picking={false}
      />
    </section>
  );
}

export function DesignCompareView(props: DesignCompareViewProps): JSX.Element {
  const { mode, a, b } = props;
  const root = useRef<HTMLDivElement | null>(null);
  useCover(root);
  const [rowRef, width] = useElementWidth<HTMLDivElement>();
  const [front, setFront] = useState<CompareSide>("a");
  const both = compareShowsBoth(width);
  const palette = paletteFor(mode);
  return (
    <div
      ref={root}
      role="region"
      aria-label={uiText("design.compare.label")}
      tabIndex={-1}
      style={{
        position: "absolute",
        inset: 0,
        zIndex: layers.raised,
        display: "flex",
        flexDirection: "column",
        background: palette.windowBackground,
        color: palette.ink
      }}
    >
      <div style={{ ...rowStyle, flexWrap: "wrap" }}>
        {both ? null : (
          <SegmentedControl
            mode={mode}
            label={uiText("design.compare.switch")}
            segments={[
              { value: "a" as const, title: "A", label: a.name },
              { value: "b" as const, title: "B", label: b.name }
            ]}
            value={front}
            onChange={setFront}
          />
        )}
        <span style={{ flex: 1 }} />
        <Button
          mode={mode}
          size="compact"
          variant="secondary"
          disabled={props.combineWaits !== null}
          {...(props.combineWaits ? { title: props.combineWaits } : {})}
          onClick={props.onCombine}
        >
          {uiText("design.compare.combine")}
        </Button>
        <Button mode={mode} size="compact" variant="secondary" onClick={props.onClose}>
          {uiText("design.compare.close")}
        </Button>
      </div>
      <div
        ref={rowRef}
        style={{ position: "relative", display: "flex", flex: 1, minHeight: 0, minWidth: 0 }}
      >
        <Column view={props} column={a} stacked={both ? null : { shown: front === "a" }} />
        <Column view={props} column={b} stacked={both ? null : { shown: front === "b" }} />
      </div>
    </div>
  );
}
