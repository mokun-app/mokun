/**
 * The Design preview in the companion slot (round "native preview"): the
 * preview bar above the page's native frame (`DesignPreviewFrame`), or what
 * shows instead (no page yet, the variant board). It takes the browser
 * companion's slot and metrics (`companion: "browser"`, the widest
 * companion) but is not the browser pane: the agent's browsing in a design
 * chat never moves it, and it never drives Chromium.
 *
 * The page panel (`DesignPagePanel`) is docked at the right of the preview, or — where the page
 * would fall below its minimum width — lies over the page's right edge. Escape closes the
 * innermost layer first (a select mode, the panel's Comments or History view, the board — `onEscape`), then leaves the expanded state — never out of a
 * field or the page itself. The preview has no close of its own: it is the
 * open project's floor of the companion slot, and the bar's back leaves it.
 * A page that cannot load shows why and offers Reload.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import { useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { BACK_CARD_PADDING, shellCardStyle } from "../shell/MainShell.js";
import type { DesignPreviewZoomKey } from "@mokun/runtime/design-preview-agent";
import { useCompanionEscape } from "../shell/use-companion-escape.js";
import { useCompanionZoom } from "../shell/use-companion-zoom.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { DesignMotionTransport } from "../../domain/design-motion.js";
import { DesignMotionBar } from "./DesignMotionBar.js";
import type { DraftSource } from "./design-generating-source-flow.js";
import { DesignStageOverlay } from "./DesignStageOverlay.js";
import { DesignProgressStrip } from "./DesignProgressSteps.js";
import type { DesignStage } from "../../domain/design-progress.js";
import { DesignPagePanelDock, type DesignPanelDock } from "./DesignPagePanel.js";
import { BoardZoomLayer } from "./BoardZoomLayer.js";
import { DesignBoardPath, type DesignBoardPathProps } from "./DesignBoardPath.js";
import type { TileRect, ZoomStage } from "./design-board-zoom.js";
import { DesignPreviewFrame, type DesignPreviewFrameProps } from "./DesignPreviewFrame.js";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import { useStageLayer } from "./use-design-stage.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

/** What the generating stage shows while a turn writes in the design's chat. */
export interface DesignGeneratingFacts {
  /** A turn is running in the design's chat. */
  working: boolean;
  /** The runtime's current step label; null when it names none yet. */
  step: string | null;
  /** When the turn began (ms since the epoch); null when unknown. */
  startedAt: number | null;
  /** Which of the three steps the turn is in; absent or null when the runtime says none. */
  progress?: DesignStage | null;
  /** Characters of the page written so far; null when the runtime does not say. */
  chars: number | null;
  /** The end of the page source being streamed; null until the runtime answers or when it cannot. */
  source: DraftSource | null;
  /** The output type the design was asked as; absent when unknown. */
  outputType?: string | undefined;
}

/** A page over the board: it grows out of `from` and falls back into it. */
export interface DesignBoardZoom {
  stage: ZoomStage;
  from: TileRect | null;
  onSettled: () => void;
}

export interface DesignPreviewPaneProps {
  mode: ThemeMode;
  /** The preview bar (or Present's strip). */
  bar: JSX.Element | null;
  frame: Omit<DesignPreviewFrameProps, "mode"> | null;
  /** What the bar's actions came to; it lies over the page. */
  status?: ReactNode;
  /** Shown instead of the frame (no page yet, the variant board); under the frame while `boardZoom` is set. */
  previewContent: ReactNode;
  /** The frame is a page zoomed into from the board (`previewContent`), which stays mounted underneath. */
  boardZoom?: DesignBoardZoom | null | undefined;
  /** Where the shown page sits in its design; the design's name goes back to the board. */
  path?: Omit<DesignBoardPathProps, "mode"> | null | undefined;
  /** The frame cannot show the page (staging failed). */
  error: string | null;
  /** The turn writing the page: the stage covers the pane until the page has painted. */
  generating?: DesignGeneratingFacts | undefined;
  /** Shown beside the frame (the presenter view's notes and next slide). */
  side?: ReactNode;
  /** The page panel at the preview's right; null / absent: no design is open. */
  panel?: DesignPanelDock | null | undefined;
  /** A deck's speaker-notes pane, under the frame. */
  notes?: ReactNode;
  /** The shown page is a motion page: its film's transport shows below the frame. */
  motion?: DesignMotionTransport | null;
  /** Closes the preview's innermost layer; true when it did. */
  onEscape?: (() => boolean) | undefined;
  /** A zoom chord typed on the pane's chrome. */
  onZoomKey?: ((key: DesignPreviewZoomKey) => void) | undefined;
  /** Load the page again (the frame did not come up). */
  onReload?: (() => void) | undefined;
  expanded: boolean;
  onToggleExpanded: () => void;
}

/** The page's frame with what stands beside it: the notes under it, a side view, the film's transport. */
function PageBody(
  props: DesignPreviewPaneProps & {
    frame: Omit<DesignPreviewFrameProps, "mode">;
    pageUp: boolean;
    onUp: (up: boolean) => void;
    onCurrent: (current: boolean) => void;
  }
): JSX.Element {
  const { frame, generating } = props;
  // Once the page is up the steps stand above it, never over its own controls.
  const steps = props.pageUp && generating?.working ? (generating.progress ?? null) : null;
  return (
    // The frame keeps its place whether or not a side panel or the transport stands beside it, so neither reloads the page.
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, minWidth: 0 }}>
      <div style={{ display: "flex", flex: 1, minHeight: 0, minWidth: 0 }}>
        <div
          style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, minWidth: 0 }}
        >
          {steps ? (
            <DesignProgressStrip
              mode={props.mode}
              progress={steps}
              startedAt={generating?.startedAt ?? null}
            />
          ) : null}
          {/* The stage has its own status until the page is on screen. */}
          <DesignPreviewFrame
            mode={props.mode}
            {...frame}
            drafting={frame.drafting === true && props.pageUp && !steps}
            onUp={props.onUp}
            onCurrent={props.onCurrent}
          />
          {props.notes ?? null}
        </div>
        {props.side ?? null}
      </div>
      {props.motion ? (
        <DesignMotionBar
          mode={props.mode}
          motion={props.motion.state}
          onGo={props.motion.onGo}
          marks={props.motion.marks}
          onMark={props.motion.onMark}
        />
      ) : null}
    </div>
  );
}

/** What stands where the page would: it is still opening, or it cannot be shown (with Reload). */
function PaneEmpty(props: DesignPreviewPaneProps): JSX.Element {
  return (
    <EmptyState
      mode={props.mode}
      glyph="browser"
      title={props.error ? uiText("design.pane.cannotShow") : uiText("design.pane.opening")}
      text={props.error ?? ""}
      {...(props.error && props.onReload
        ? {
            action: (
              <Button mode={props.mode} size="compact" variant="secondary" onClick={props.onReload}>
                {uiAction("page.reload").label}
              </Button>
            )
          }
        : {})}
    />
  );
}

/** The shown page could not be loaded again; what is on screen stays. */
function PaneFailure(props: {
  mode: ThemeMode;
  error: string;
  onReload?: (() => void) | undefined;
}): JSX.Element {
  return (
    <div
      role="alert"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 12px",
        ...sizeStyle("caption"),
        color: paletteFor(props.mode).danger
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>{props.error}</span>
      {props.onReload ? (
        <Button mode={props.mode} size="compact" variant="secondary" onClick={props.onReload}>
          {uiAction("page.reload").label}
        </Button>
      ) : null}
    </div>
  );
}

export function DesignPreviewPane(props: DesignPreviewPaneProps): JSX.Element {
  const { mode, frame } = props;
  const paneRef = useRef<HTMLElement | null>(null);
  useCompanionEscape(paneRef, {
    expanded: props.expanded,
    onToggleExpanded: props.onToggleExpanded,
    claim: props.onEscape
  });
  useCompanionZoom(paneRef, props.onZoomKey);
  const [rowRef, rowWidth] = useElementWidth<HTMLDivElement>();
  const [pageUp, setPageUp] = useState(false);
  // The shown page's own document has painted: a zoom into it waits for this.
  const [pageCurrent, setPageCurrent] = useState(false);
  const stage = useStageLayer({
    working: props.generating?.working === true && !props.previewContent,
    hasPage: Boolean(frame?.src),
    pageUp,
    failed: props.error !== null
  });

  const pageBody: ReactNode =
    frame && frame.src ? (
      <PageBody
        {...props}
        frame={frame}
        pageUp={pageUp}
        onUp={setPageUp}
        onCurrent={setPageCurrent}
      />
    ) : null;
  const empty = <PaneEmpty {...props} />;

  const zoom = props.boardZoom ?? null;
  const body: ReactNode =
    props.previewContent && zoom ? (
      <>
        {props.previewContent}
        <BoardZoomLayer
          mode={mode}
          stage={zoom.stage}
          from={zoom.from}
          // No frame to wait for: the empty state or the failure shows, and grows.
          painted={pageBody === null || pageCurrent}
          onSettled={zoom.onSettled}
        >
          {pageBody ?? empty}
        </BoardZoomLayer>
      </>
    ) : props.previewContent ? (
      props.previewContent
    ) : (
      (pageBody ?? empty)
    );

  const dock = props.panel ?? null;
  const reportRow = dock?.onRowWidth;
  useEffect(() => reportRow?.(rowWidth), [reportRow, rowWidth]);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        minHeight: 0,
        minWidth: 0,
        boxSizing: "border-box",
        padding: BACK_CARD_PADDING
      }}
    >
      <aside
        ref={paneRef}
        aria-label={uiText("design.bar.label")}
        data-design-preview-card=""
        style={{ ...shellCardStyle(mode, "paper"), display: "flex", flexDirection: "column" }}
      >
        {props.bar}
        <Divider mode={mode} strength="section" />
        {props.path ? <DesignBoardPath mode={mode} {...props.path} /> : null}
        {props.error && frame?.src ? <PaneFailure {...props} error={props.error} /> : null}
        <div
          ref={rowRef}
          style={{ position: "relative", display: "flex", flex: 1, minHeight: 0, minWidth: 0 }}
        >
          <div
            style={{
              position: "relative",
              display: "flex",
              flexDirection: "column",
              flex: 1,
              minHeight: 0,
              minWidth: 0
            }}
          >
            {body}
            {props.status ?? null}
            <DesignStageOverlay mode={mode} generating={props.generating} stage={stage} />
          </div>
          {dock?.shown ? <DesignPagePanelDock mode={mode} dock={dock} rowWidth={rowWidth} /> : null}
        </div>
      </aside>
    </div>
  );
}
