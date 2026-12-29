/**
 * What the chat Canvas adds to an HTML page beyond the page itself — each a
 * button over a mechanism the Design preview already has (round "Canvas as
 * the design viewer"):
 *
 * - Export: the formats the runtime names for the page (`exports` of its
 *   preview unit), saved through the same export hook, notes and recording
 *   progress as Design (`use-design-export.ts`).
 * - Devices and zoom: the Design preview's own table and menu entries; the
 *   page zooms by the keys the page agent reports.
 * - Deck: the stepper over the page agent's `deck` / `deckGo`.
 * - Motion: the Design preview's film bar over `motion` / `motionGo`.
 * - Live draft: the page the model is writing now (`TurnStepSnapshot.designDraft`)
 *   shows in place of the file while it streams; nothing else acts on a page
 *   that is not finished.
 * - Review (a page of the chat's own folders): comment pins on its elements,
 *   its earlier versions and Improve, the Design preview's state
 *   handed in as `review` (`CanvasReviewParts.tsx` draws it).
 *
 * The page's frame, its shown file and its draft are `useArtifactPage`; this
 * only composes them with the chrome. Presentation state (device, zoom) is
 * this view's own.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { designTargetKey, useActionLines } from "../../app/design-action-target.js";
import type { CanvasReview } from "../../app/use-canvas-page-review.js";
import { useDesignMotionMoments } from "../../app/use-design-motion.js";
import { useDesignView } from "../../app/use-design-view.js";
import { useDesignExport, useVideoExportLine } from "../../app/use-design-export.js";
import type { DesignDraftTarget } from "../../app/use-design-live-views.js";
import { artifactRouteRef } from "../../application/artifact-catalog.js";
import { draftIsPage } from "../../domain/design-draft.js";
import { exportFormatsForPage, type DesignPreviewUnit } from "../../domain/design-catalog.js";
import {
  FS_PAGE_EXPORT_FORMATS,
  type DesignExportArtifact,
  type DesignExportFormat
} from "../../domain/design-export.js";
import {
  clampZoom,
  effectiveScale,
  shownScale,
  zoomForAgentKey,
  type DesignDevice,
  type DesignFrameLayout,
  type DesignZoom
} from "../../domain/design-zoom.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import {
  DESIGN_DEVICES,
  deviceButtonText,
  deviceMenuEntries,
  shareMenuEntries
} from "../design/design-preview-menus.js";
import type { FrameFocusWish } from "../design/use-design-frame-stack.js";
import { DesignMotionBar } from "../design/DesignMotionBar.js";
import { useDesignExportChoice } from "../design/use-design-export-choice.js";
import {
  ArtifactPageView,
  useArtifactPage,
  type ArtifactPage,
  type ArtifactPagePort
} from "../inspector/ArtifactPageFrame.js";
import type { DesignPreviewDeckCommand } from "@mokun/runtime/design-preview-agent";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { CanvasMenuButton } from "./CanvasMenuButton.js";
import type { MenuEntry } from "../../ui/primitives/Menu.js";
import { CanvasDeckBar, CanvasExportLine } from "./CanvasPageBars.js";
import { collectionOverlay } from "../design/DesignCollectionChip.js";
import type { CanvasReferencePick } from "./use-canvas-reference-pick.js";
import {
  canvasReviewBanner,
  canvasReviewFrame,
  canvasReviewOverlay,
  canvasReviewPanel,
  canvasReviewEntries,
  canvasReviewTool,
  reviewBlockedReason
} from "./CanvasReviewParts.js";

/** What the app layer knows about the chat's pages and its live turn. */
export interface CanvasPageTools {
  /** Native export (the save dialog over the artifact route). */
  exportArtifact: DesignExportArtifact;
  /** The chat's artifact folders as the runtime lists them (`listChatArtifactPreviews`). */
  units: readonly DesignPreviewUnit[];
  /** The page the model is writing now in this chat; null when none. */
  draft: DesignDraftTarget | null;
}

export interface CanvasHtmlPageInput {
  mode: ThemeMode;
  /** Absent (or no file): no page is shown and nothing is staged. */
  port: ArtifactPagePort | null;
  sessionId: string | null;
  relativePath: string | null;
  revision: number;
  reloadToken: number;
  /** Select (`use-canvas-reference-pick.ts`): the page agent's reference mode, the chip and the asking. */
  pick: CanvasReferencePick;
  tools: CanvasPageTools | undefined;
  /** Comments, versions and requests of the pinned page; absent: none are offered. */
  review: CanvasReview | undefined;
  /** Esc typed in the page with no layer left (the pane's Present and expand state end). */
  onLeave?: (() => void) | undefined;
  /** The user opened the page: it takes the keyboard once it is up. */
  focus?: FrameFocusWish | undefined;
}

export interface CanvasHtmlPage {
  /** The page and the strips under it; null when no page is shown. */
  body: ReactNode | null;
  /** Device and Export for the header: each as its button and as its rows once it folds into "…". */
  tools: CanvasPageButtons | null;
  /** Comment, the element tool of a page that keeps comments; null without a review. */
  commentTool: CanvasBarButton | null;
  /** Improve, Undo / Redo and History for the header's "…" menu. */
  reviewEntries: MenuEntry[];
  /** The frame shows a page still being written: Select, Present and Export wait. */
  drafting: boolean;
  /** An earlier version is on screen: Select, Present and Export wait for the current page. */
  olderVersion: boolean;
  /** Moves a deck page's stage (Present's keys); absent for any other page. */
  deckGo: ((command: DesignPreviewDeckCommand) => void) | undefined;
  /** A zoom chord typed on the pane's chrome (the page's own arrive through its agent). */
  onZoomKey: CanvasView["onZoomKey"];
  /** The device the page is shown at; Compare with the running app measures at the same one. */
  device: DesignDevice;
}

/** One bar button of the header: drawn at wide widths, its rows head the "…" menu once the contract folds it. */
export interface CanvasBarButton {
  node: ReactNode;
  rows: MenuEntry[];
}

export interface CanvasPageButtons {
  device: CanvasBarButton;
  /** Export, for the formats the runtime named; null without any. */
  share: CanvasBarButton | null;
  /** The recording's length step of a folded Export, which has no button to open it under. */
  shareFollowUp: { label: string; entries: MenuEntry[]; onClose: () => void } | null;
}

const NO_EXPORT: DesignExportArtifact = async () => null;

/** Devices and zoom are this view's presentation (`contracts/design-preview-devices.json`). */
function useCanvasView() {
  const [device, setDevice] = useState<DesignDevice>("fit");
  const [zoom, setZoomState] = useState<DesignZoom>("fit");
  const setZoom = useCallback((next: DesignZoom) => setZoomState(clampZoom(next)), []);
  const [layout, setLayout] = useState<DesignFrameLayout | undefined>(undefined);
  const drawnScale = layout ? effectiveScale(layout) : undefined;
  const latest = useRef({ zoom, drawnScale });
  latest.current = { zoom, drawnScale };
  const onZoomKey = useCallback(
    (key: Parameters<typeof zoomForAgentKey>[0]) =>
      setZoom(zoomForAgentKey(key, latest.current.zoom, latest.current.drawnScale)),
    [setZoom]
  );
  return { device, setDevice, zoom, setZoom, layout, setLayout, onZoomKey };
}

/** The export of the shown page: the run, the lines it leaves and the recording-length step. */
function useCanvasExport(input: {
  port: ArtifactPagePort | null;
  sessionId: string | null;
  shownRef: string;
  tools: CanvasPageTools | undefined;
  device: DesignDevice;
}) {
  const { sessionId, shownRef } = input;
  const lines = useActionLines(designTargetKey({ sessionId, ref: shownRef }));
  const run = useDesignExport({
    connectionId: input.port?.connectionId ?? null,
    exportArtifact: input.tools?.exportArtifact ?? NO_EXPORT,
    device: input.device,
    lines
  });
  const choice = useDesignExportChoice((format, duration) => {
    if (sessionId) run.exportPage({ sessionId, ref: shownRef }, format, duration);
  });
  return { lines, run, choice, progress: useVideoExportLine(run.exporting) };
}

type CanvasView = ReturnType<typeof useCanvasView>;
type CanvasExport = ReturnType<typeof useCanvasExport>;

/** The page the model is writing, when it is the pinned one — named by the pinned page's ref, which the route serves. */
export function pinnedDraft(
  tools: CanvasPageTools | undefined,
  sessionId: string | null,
  pageRef: string
): DesignDraftTarget | null {
  const draft = tools?.draft;
  return draft && draft.sessionId === sessionId && draftIsPage(draft.ref, pageRef)
    ? { ...draft, ref: pageRef }
    : null;
}

/** Device (with zoom) and Export; Export only for formats the runtime named. */
function canvasToolbar(input: {
  mode: ThemeMode;
  view: CanvasView;
  exporter: CanvasExport;
  formats: readonly DesignExportFormat[] | null;
  scale: number | undefined;
  /** Why Export waits (a page being written, an earlier version on screen); null: it does not. */
  blocked: string | null;
}): CanvasPageButtons {
  const { mode, view, exporter, formats } = input;
  const deviceView = DESIGN_DEVICES.find((entry) => entry.value === view.device);
  const deviceRows = deviceMenuEntries(view.device, view.setDevice, {
    zoom: view.zoom,
    onZoom: view.setZoom
  });
  const followUp = exporter.choice.followUp
    ? { label: uiText("design.bar.videoLength"), ...exporter.choice.followUp }
    : null;
  const shareRows =
    formats && formats.length > 0
      ? shareMenuEntries({
          formats,
          exporting: exporter.run.exporting !== null,
          onCancel: exporter.run.cancelExport,
          onExport: exporter.choice.choose
        })
      : null;
  return {
    device: {
      node: (
        <CanvasMenuButton
          mode={mode}
          label={uiText("design.bar.device", { name: deviceButtonText(view.device, input.scale) })}
          menuLabel={uiText("design.bar.menuDevice")}
          glyph={deviceView?.glyph ?? DESIGN_DEVICES[0]!.glyph}
          entries={deviceRows}
        />
      ),
      rows: deviceRows
    },
    share: shareRows
      ? {
          node: (
            <CanvasMenuButton
              mode={mode}
              label={uiAction("design.export").label}
              menuLabel={uiAction("design.export").label}
              glyph={exporter.run.exporting ? "circle-notch" : uiAction("design.export").glyph}
              disabledReason={input.blocked}
              entries={shareRows}
              followUp={followUp}
            />
          ),
          // Folded, Export is its formats as plain rows (`foldForm` of the canvas.page bar): no headers.
          rows: shareRows
            .filter((row) => row.kind === "item")
            .map((row) => (input.blocked && row.kind === "item" ? { ...row, disabled: true } : row))
        }
      : null,
    shareFollowUp: followUp
  };
}

/** The first failure to show under the page: the export's, else a request's. */
function lineError(
  exporter: CanvasExport,
  review: CanvasReview | undefined
): { text: string | null; dismiss: () => void } {
  const own = exporter.lines.error.text;
  return own || !review?.requestError
    ? { text: own, dismiss: () => exporter.lines.error.set(null) }
    : { text: review.requestError.text, dismiss: review.requestError.dismiss };
}

/** The page, its history banner, a deck's stepper, a film's bar, the review panel and the line a failure leaves. */
function canvasBody(input: {
  mode: ThemeMode;
  page: ArtifactPage;
  view: CanvasView;
  exporter: CanvasExport;
  picking: boolean;
  review: CanvasReview | undefined;
  overlay: ReturnType<typeof canvasReviewOverlay>;
  focus: FrameFocusWish | undefined;
}): ReactNode {
  const { mode, page, view, exporter, review } = input;
  const { frame, drafting } = page;
  // A page still being written has no deck or film to move yet.
  const deck = drafting ? null : frame.deck;
  const motion = drafting ? null : frame.motion;
  const error = lineError(exporter, review);
  return (
    <>
      {review ? canvasReviewBanner(mode, review) : null}
      <ArtifactPageView
        mode={mode}
        page={page}
        device={view.device}
        zoom={view.zoom}
        picking={input.picking}
        onLayout={view.setLayout}
        overlay={input.overlay}
        focus={input.focus}
      />
      {deck ? (
        <CanvasDeckBar
          mode={mode}
          deck={deck}
          onGo={(direction) => frame.deckGo({ command: direction < 0 ? "prev" : "next" })}
        />
      ) : null}
      {motion ? <DesignMotionBar mode={mode} motion={motion} onGo={frame.motionGo} /> : null}
      <CanvasExportLine
        mode={mode}
        error={error.text}
        progress={exporter.progress}
        notice={exporter.lines.notice.text}
        onDismissError={error.dismiss}
        onDismissNotice={() => exporter.lines.notice.set(null)}
      />
      {review ? canvasReviewPanel(mode, review) : null}
    </>
  );
}

export function useCanvasHtmlPage(input: CanvasHtmlPageInput): CanvasHtmlPage {
  const { mode, port, sessionId, relativePath, tools, pick } = input;
  const { picking } = pick;
  const active = port !== null && sessionId !== null && relativePath !== null;
  const pageRef = relativePath !== null ? artifactRouteRef(relativePath) : "";
  const view = useCanvasView();
  const moments = useDesignMotionMoments();
  const pageView = useDesignView();
  const page = useArtifactPage({
    port: active ? port : null,
    sessionId: sessionId ?? "",
    relativePath: relativePath ?? "",
    revision: input.revision,
    // An undo / redo rewrote the file: the page loads again where the reader is.
    reloadToken: input.reloadToken + (input.review?.history?.applied ?? 0),
    picking,
    pickEpoch: pick.epoch,
    onPicked: (message, ref) => pick.onPicked(message, ref, pageView.read),
    onSelectionEmptied: pick.onSelectionEmptied,
    onEscape: pick.stop,
    onLeave: input.onLeave,
    draft: active ? pinnedDraft(tools, sessionId, pageRef) : null,
    onZoomKey: view.onZoomKey,
    review: input.review ? canvasReviewFrame(input.review, moments) : undefined
  });
  const { frame, shownRef, drafting } = page;
  moments.track(frame.motion);
  // What the viewer shows travels with a reference and with every request.
  const shown = {
    version: input.review && shownRef === pageRef ? input.review.versions.shown : null,
    deck: frame.deck,
    motion: frame.motion,
    device: view.device
  };
  pageView.track(shown);
  input.review?.view.track(shown);
  // A page being written is not picked from: Select ends when a draft appears.
  const stopPicking = pick.stop;
  useEffect(() => {
    if (drafting && picking) stopPicking();
  }, [drafting, picking, stopPicking]);
  const exporter = useCanvasExport({ port, sessionId, shownRef, tools, device: view.device });
  if (!active) {
    return {
      body: null,
      tools: null,
      commentTool: null,
      reviewEntries: [],
      drafting: false,
      olderVersion: false,
      deckGo: undefined,
      onZoomKey: view.onZoomKey,
      device: view.device
    };
  }

  // The unit that holds the shown file, else the pinned one (a link led to a file without a listing).
  const listed =
    tools && sessionId
      ? (exportFormatsForPage(tools.units, sessionId, shownRef) ??
        exportFormatsForPage(tools.units, sessionId, pageRef))
      : null;
  // A code mockup is no chat unit: the route exports its stills (`FS_PAGE_EXPORT_FORMATS`).
  const formats =
    listed ??
    (tools && sessionId && shownRef.startsWith("@fs/") ? [...FS_PAGE_EXPORT_FORMATS] : null);
  const scale = view.layout ? shownScale(view.layout, frame.deck !== null) : undefined;
  // Pins and versions belong to the pinned file, not to one a link led to.
  const review = input.review && shownRef === pageRef ? input.review : undefined;
  const olderVersion = review?.versions.shown != null;
  const blocked = review
    ? reviewBlockedReason(review)
    : drafting
      ? uiText("design.draft.blocked")
      : null;
  return {
    body: canvasBody({
      mode,
      page,
      view,
      exporter,
      picking,
      review,
      focus: input.focus,
      overlay:
        collectionOverlay(mode, pick.collection) ??
        (review ? canvasReviewOverlay({ mode, review, moments, live: frame.selectionRect }) : null)
    }),
    tools: canvasToolbar({ mode, view, exporter, formats, scale, blocked }),
    commentTool: review ? canvasReviewTool({ mode, review, onStart: pick.stop }) : null,
    reviewEntries: review ? canvasReviewEntries(review) : [],
    drafting,
    olderVersion,
    deckGo: !drafting && !olderVersion && frame.deck ? frame.deckGo : undefined,
    onZoomKey: view.onZoomKey,
    device: view.device
  };
}
