/**
 * Chat canvas companion: the selected artifact beside the transcript. A
 * whiteboard opens in the shared board editor (same core as the Mac canvas
 * and the standalone file); an HTML page runs live in the Design preview's
 * frame on the runtime route (`useCanvasHtmlPage`: the page plus export,
 * devices and zoom, deck and film bars, the live draft); images go through the
 * native scoped `ArtifactPreview`. Present = the Canvas over the window, full
 * screen, Esc ends it. Reference: `Chat/ChatCanvasPane.swift`.
 *
 * A page of the chat's own folders also offers Comment (pins on elements),
 * Improve and History (earlier versions) — the Design preview's state, handed
 * in as `review`. The header is the `canvas.page` bar of
 * `contracts/ui-actions.json` (`canvas-bar.tsx`): Preview / Source, one element
 * tool (Comment where the page keeps comments, else Select), device and zoom,
 * Export, Open in Design as the primary for every page that can go to Design,
 * "…", Expand and Close; what does not fit folds into "…".
 *
 * Geometry is not decided here: the shell resolver sizes the pane
 * (`layout.companion`). Expand is offered only while a split is possible
 * (`allowsSplit`); Escape leaves Expand first, then closes the canvas.
 *
 * Chrome (Swift `ChatCanvasChrome.swift`): the paper shell card like the code
 * editor, with the inspector's heading language — accent kind tile, file
 * name, kind subtitle — and borderless toolbar buttons that fill on hover.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import { useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { useElementWidth } from "../../ui/primitives/use-element-width.js";
import { artifactKindIcon, artifactKindLabel, artifactKindOf } from "../../domain/artifact-kind.js";
import {
  canvasOffersSource,
  canvasRendererFor,
  type CanvasRenderer
} from "../../domain/canvas-renderer.js";
import { CanvasChanges, type ReadFileChange } from "./CanvasChanges.js";
import { CanvasFileBody, type CanvasFileRenderer } from "./CanvasFileBody.js";
import { CanvasMedia, type MediaStreamPort, type ReadMediaTranscript } from "./CanvasMedia.js";
import type { RenderDocumentPages } from "./CanvasPages.js";
import type { ReadTablePreview } from "./CanvasTable.js";
import { artifactRouteRef, isAbsoluteLocalPath } from "../../application/artifact-catalog.js";
import {
  driftBadge,
  pageDrift,
  type DriftBadgeView,
  type DriftUpdate
} from "../../domain/design-drift.js";
import { basename } from "../../domain/workspace-path.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { ArtifactPreview, type ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import type { CanvasReview } from "../../app/use-canvas-page-review.js";
import { BACK_CARD_PADDING, shellCardStyle } from "../shell/MainShell.js";
import type { WhiteboardHostDeps } from "./whiteboard/tauri-whiteboard-host.js";
import { WhiteboardCanvas } from "./whiteboard/WhiteboardCanvas.js";
import { CanvasHeader, CanvasSourceToggle } from "./CanvasHeader.js";
import { CanvasEmptyState, CanvasPickError } from "./CanvasActionButtons.js";
import {
  CanvasFoldedFollowUp,
  canvasBarParts,
  canvasElementTool,
  canvasRouteRows
} from "./canvas-bar.js";
import {
  useOpenInDesignTarget,
  type OpenInDesignPort,
  type OpenInDesignTarget
} from "./OpenInDesignPanel.js";
import { canvasPosition, type CanvasFile } from "../../domain/canvas-files.js";
import { closeReviewLayer } from "./CanvasReviewParts.js";
import { useCanvasPresent } from "./use-canvas-present.js";
import {
  useCanvasReferencePick,
  type CanvasAsk,
  type CanvasQuickEdit
} from "./use-canvas-reference-pick.js";
import { useCanvasHtmlPage, type CanvasPageTools } from "./use-canvas-html-page.js";
import type { FrameFocusWish } from "../design/use-design-frame-stack.js";
import { useCompanionEscape } from "../shell/use-companion-escape.js";
import { useCompanionZoom } from "../shell/use-companion-zoom.js";
import { uiText } from "../../i18n/ui-text.js";
import type { PageKind } from "../../ui/actions/ui-page-kinds.js";
import type { ProvenanceChipProps } from "./ProvenanceChip.js";
import { useCanvasCompare, type CanvasCompare } from "./use-canvas-compare.js";

export { CANVAS_CHROME, CHROME_ROW } from "./CanvasHeader.js";

/** The pinned page's way into Design: the header's primary asks the one dialog about `target`. */
export interface CanvasOpenInDesign {
  port: OpenInDesignPort;
  target: OpenInDesignTarget;
}

export interface ChatCanvasPaneProps {
  mode: ThemeMode;
  sessionId: string | null;
  relativePath: string | null;
  loader: ArtifactPreviewLoader | null;
  /** Runtime actions for the board editor; absent → static preview only. */
  whiteboard?: WhiteboardHostDeps | undefined;
  /** PDF / Office pages (`renderDocumentPreview`); absent → no paged preview. */
  renderPages?: RenderDocumentPages | undefined;
  /** CSV / spreadsheet tables (`readTablePreview`); absent → no table view. */
  readTable?: ReadTablePreview | undefined;
  /** "What changed" (`fileChangePreview`); absent → no Changes button. */
  readChanges?: ReadFileChange | undefined;
  /** On-disk path of the pinned file (the listing's), for the media player. */
  diskPath?: string | null;
  /** Staged media URLs (`stageMediaStream`); absent → no playback. */
  mediaStream?: MediaStreamPort | undefined;
  /** Recording transcripts (`readMediaTranscript`, cache only). */
  readTranscript?: ReadMediaTranscript | undefined;
  /** Every file this chat's canvas can show, in catalog order; several → a title menu and "N of M". */
  canvasFiles?: ReadonlyArray<CanvasFile> | undefined;
  /** Pins another of `canvasFiles`. */
  onOpenFile?: ((path: string) => void) | undefined;
  /** The pinned file is no longer on disk (a settled listing no longer names it): the "File is gone" state. */
  missing?: boolean;
  /** Bumps when the pinned file changes on disk (listing mtime): bodies re-read it. */
  revision?: number;
  /** Canvas fills the detail (shell `canvasExpanded`). */
  expanded?: boolean;
  /** Chat + canvas fit side by side — the only case Expand means anything. */
  allowsSplit?: boolean;
  /** The window's full screen (desktop bridge); absent: Present only fills the window. */
  fullscreen?: ((on: boolean) => void) | undefined;
  /**
   * Ask in chat: an element picked in a page (`ref` = the file it is in)
   * becomes a reference chip in this chat's composer; resolves to the
   * refusal reason, or null. Absent → no Select.
   */
  askInChat?: CanvasAsk | undefined;
  /** Quick edit of the elements collected for Ask in chat; absent → the chip only asks in chat. */
  quickEdit?: CanvasQuickEdit | undefined;
  /** "Open in Design" for the pinned page, when it can go to Design; absent → no primary. */
  openInDesign?: CanvasOpenInDesign | undefined;
  /** Export, the chat's page listing and the live draft of an HTML page; absent → none of them. */
  pageTools?: CanvasPageTools | undefined;
  /** Comments, versions, edits and requests of a page whose kind has them; absent → none of them. */
  review?: CanvasReview | undefined;
  /** What the runtime says the pinned page is (`canvasPageKind`); its routes to Design show in "…". */
  pageKind?: PageKind | null | undefined;
  /** Where the pinned page was copied from, with the way back; absent for a page that is no copy. */
  provenance?: ProvenanceChipProps | undefined;
  /** Compare the pinned mockup with the running app; absent for any other page. */
  compare?: CanvasCompare | undefined;
  onToggleExpanded?: (() => void) | undefined;
  /** The user opened this page: it takes the keyboard once it is up (arrows step a deck, zoom keys work). */
  focus?: FrameFocusWish | undefined;
  onClose: () => void;
}

export function ChatCanvasPane({
  mode,
  sessionId,
  relativePath,
  loader,
  whiteboard,
  renderPages,
  readTable,
  readChanges,
  diskPath = null,
  mediaStream,
  readTranscript,
  canvasFiles = [],
  onOpenFile,
  missing = false,
  revision = 0,
  expanded = false,
  allowsSplit = true,
  fullscreen,
  askInChat,
  quickEdit,
  openInDesign,
  pageTools,
  review,
  pageKind = null,
  provenance,
  compare,
  onToggleExpanded,
  focus,
  onClose
}: ChatCanvasPaneProps): JSX.Element {
  const palette = paletteFor(mode);
  const paneRef = useRef<HTMLElement | null>(null);
  const [widthRef, barWidth] = useElementWidth<HTMLElement>();
  const bindPane = (element: HTMLElement | null): void => {
    paneRef.current = element;
    widthRef.current = element;
  };
  // Swift: Escape exits Expand first, then closes.
  useCompanionEscape(paneRef, {
    expanded,
    onToggleExpanded,
    onClose,
    claim: () => closeReviewLayer(review)
  });

  const [reloadToken, setReloadToken] = useState(0);
  const [isBoard, setIsBoard] = useState(false);
  const [showingChanges, setShowingChanges] = useState(false);
  const [showingSource, setShowingSource] = useState(false);
  const designDialog = useOpenInDesignTarget(mode, openInDesign?.port);
  const closeDesignDialog = useRef(designDialog.close);
  closeDesignDialog.current = designDialog.close;
  // Select: the next click in the page becomes a composer reference.
  const pick = useCanvasReferencePick({ ask: askInChat, quickEdit, pinned: relativePath });
  useEffect(() => {
    setIsBoard(false);
    setShowingChanges(false);
    setShowingSource(false);
    closeDesignDialog.current();
  }, [relativePath]);

  const isHtml = relativePath !== null && /\.html?$/i.test(relativePath);
  const kind = relativePath ? artifactKindOf(relativePath) : null;
  // A pin the table does not name renders like before (the static preview).
  const renderer = relativePath ? (canvasRendererFor(relativePath) ?? "html") : null;
  const media = renderer === "audio" || renderer === "video";
  // A page's text instead of the page: Swift `offersSource` (pages, Markdown, SVG).
  const offersSource = relativePath !== null && canvasOffersSource(relativePath) && !isBoard;
  const sourceShown = offersSource && showingSource && !showingChanges;
  const fileBody: CanvasFileRenderer | null = sourceShown
    ? "source"
    : renderer === "html" || renderer === "image" || renderer === null || media
      ? null
      : renderer;
  const showsBoard =
    isHtml && whiteboard !== undefined && canHoldBoard(relativePath) && !sourceShown;
  // Esc typed in the page never reaches the pane's own Escape; the page agent reports it.
  const leave = useRef<() => void>(() => undefined);
  const htmlPage = useCanvasHtmlPage({
    mode,
    port:
      renderer === "html" && !isBoard && !sourceShown && !missing ? (loader?.pages ?? null) : null,
    sessionId,
    relativePath,
    revision,
    reloadToken,
    pick,
    tools: pageTools,
    review,
    focus,
    onLeave: () => leave.current()
  });
  const page = htmlPage.body;
  const comparing = useCanvasCompare(mode, compare, htmlPage.device, relativePath);
  const preview = relativePath
    ? (page ?? (
        <div style={PREVIEW_INSET}>
          <ArtifactPreview
            mode={mode}
            sessionId={sessionId}
            relativePath={relativePath}
            loader={loader}
            initialHtmlMode="preview"
          />
        </div>
      ))
    : null;
  const tileGlyph = isBoard ? "pencil-simple-line" : kind ? artifactKindIcon(kind) : "squares-four";
  const presentation = useCanvasPresent({
    available: page !== null && !isBoard && !htmlPage.drafting && !htmlPage.olderVersion,
    expanded,
    fullscreen,
    onToggleExpanded,
    deckGo: htmlPage.deckGo
  });
  const present = presentation.start;
  leave.current = () => {
    if (presentation.presenting) presentation.stop();
    else if (expanded) onToggleExpanded?.();
  };
  useCompanionZoom(paneRef, htmlPage.onZoomKey);
  const subtitle = canvasSubtitle({ missing, isBoard, renderer, kind });
  const position = missing ? null : canvasPosition(canvasFiles, relativePath);
  const pageControls = page !== null && !showingChanges;
  const offersDesign =
    openInDesign &&
    !showingChanges &&
    (pageKind === "office.file" || (pageControls && renderer === "html" && !isBoard));
  const routeRows = offersDesign
    ? canvasRouteRows(pageKind, () => designDialog.offer(openInDesign.target))
    : [];
  const bar = canvasBarParts({
    mode,
    width: barWidth,
    source: offersSource && !showingChanges && (
      <CanvasSourceToggle mode={mode} source={showingSource} onChange={setShowingSource} />
    ),
    provenance: provenance ?? null,
    element: pageControls
      ? canvasElementTool({
          comment: htmlPage.commentTool,
          ask: askInChat !== undefined,
          waiting: pageKind === null,
          mode,
          picking: pick.picking,
          disabled: htmlPage.drafting || htmlPage.olderVersion,
          onToggle: () => {
            review?.select.stop();
            pick.toggle();
          }
        })
      : null,
    tools: pageControls ? htmlPage.tools : null,
    openInDesign: offersDesign ? () => designDialog.offer(openInDesign.target) : null,
    menu: {
      changes: readChanges
        ? { showing: showingChanges, onToggle: () => setShowingChanges((value) => !value) }
        : undefined,
      present: present ?? undefined,
      compare: showingChanges ? undefined : comparing.open,
      review: showingChanges ? undefined : [...htmlPage.reviewEntries, ...routeRows],
      reload: () => setReloadToken((token) => token + 1)
    }
  });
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
        ref={bindPane}
        aria-label={uiText("chat.canvas.title")}
        data-canvas-card=""
        style={{ ...shellCardStyle(mode, "paper"), display: "flex", flexDirection: "column" }}
      >
        <CanvasHeader
          mode={mode}
          glyph={tileGlyph}
          title={relativePath ? basename(relativePath) : uiText("chat.canvas.title")}
          titleHint={relativePath ?? undefined}
          subtitle={
            position ? uiText("chat.canvas.position", { kind: subtitle, ...position }) : subtitle
          }
          menu={relativePath && !missing ? bar.menu : []}
          switcher={position && onOpenFile ? { files: canvasFiles, onPick: onOpenFile } : undefined}
          badge={outdatedBadge(pageTools, sessionId, relativePath, review?.update)}
          expand={{ allowed: allowsSplit, expanded, onToggle: onToggleExpanded }}
          onClose={onClose}
          leading={relativePath && !missing ? bar.leading : null}
          buttons={relativePath && !missing ? bar.buttons : null}
          primary={relativePath && !missing ? bar.primary : null}
        />
        <Divider mode={mode} strength="section" />
        {designDialog.dialog}
        {bar.foldedFollowUp ? (
          <CanvasFoldedFollowUp mode={mode} followUp={bar.foldedFollowUp} paneRef={paneRef} />
        ) : null}
        <div
          // File bodies and live pages reload in place; the static preview remounts.
          key={`${relativePath ?? ""}${page ? "" : `:${reloadToken}`}${fileBody || page ? "" : `:${revision}`}`}
          className="cx-fade-in"
          style={{
            flex: 1,
            minHeight: 0,
            position: "relative",
            overflowY: showsBoard || fileBody || media || page ? "hidden" : "auto",
            display: "flex",
            flexDirection: "column",
            background: palette.windowBackground
          }}
        >
          <CanvasBody
            mode={mode}
            sessionId={sessionId}
            relativePath={relativePath}
            loader={loader}
            whiteboard={whiteboard}
            renderPages={renderPages}
            readTable={readTable}
            readChanges={readChanges}
            diskPath={diskPath}
            mediaStream={mediaStream}
            readTranscript={readTranscript}
            revision={revision}
            missing={missing}
            showingChanges={showingChanges}
            showsBoard={showsBoard}
            media={media}
            renderer={renderer}
            fileBody={fileBody}
            preview={preview}
            pickError={pick.error}
            onBoardChange={setIsBoard}
          />
          {comparing.panel}
        </div>
      </aside>
    </div>
  );
}

type CanvasBodyProps = Pick<
  ChatCanvasPaneProps,
  | "mode"
  | "sessionId"
  | "relativePath"
  | "loader"
  | "whiteboard"
  | "renderPages"
  | "readTable"
  | "readChanges"
  | "diskPath"
  | "mediaStream"
  | "readTranscript"
> & {
  revision: number;
  missing: boolean;
  showingChanges: boolean;
  showsBoard: boolean;
  media: boolean;
  renderer: CanvasRenderer | null;
  fileBody: CanvasFileRenderer | null;
  preview: ReactNode;
  pickError: string | null;
  onBoardChange: (isBoard: boolean) => void;
};

/** What the pinned file shows as: the file-is-gone state, changes, board, media, a file body or the page. */
function CanvasBody({
  mode,
  sessionId,
  relativePath,
  loader,
  whiteboard,
  renderPages,
  readTable,
  readChanges,
  diskPath = null,
  mediaStream,
  readTranscript,
  revision,
  missing,
  showingChanges,
  showsBoard,
  media,
  renderer,
  fileBody,
  preview,
  pickError,
  onBoardChange
}: CanvasBodyProps): JSX.Element {
  return relativePath && missing ? (
    <CanvasEmptyState mode={mode} goneFile={basename(relativePath)} />
  ) : relativePath && showingChanges && readChanges ? (
    <CanvasChanges mode={mode} path={relativePath} read={readChanges} revision={revision} />
  ) : relativePath && showsBoard && whiteboard ? (
    <WhiteboardCanvas
      mode={mode}
      sessionId={sessionId}
      relativePath={relativePath}
      deps={whiteboard}
      fallback={preview}
      onBoardChange={onBoardChange}
    />
  ) : relativePath && media ? (
    <CanvasMedia
      mode={mode}
      path={relativePath}
      diskPath={diskPath}
      isVideo={renderer === "video"}
      stream={mediaStream ?? null}
      readTranscript={readTranscript ?? null}
    />
  ) : relativePath && fileBody ? (
    <CanvasFileBody
      mode={mode}
      sessionId={sessionId}
      relativePath={relativePath}
      renderer={fileBody}
      revision={revision}
      loader={loader}
      renderPages={renderPages ?? null}
      readTable={readTable ?? null}
    />
  ) : relativePath ? (
    <>
      {preview}
      {pickError ? <CanvasPickError mode={mode} message={pickError} /> : null}
    </>
  ) : (
    <CanvasEmptyState mode={mode} goneFile={null} />
  );
}

/** The "Styles changed" pill of a listed page a design-system change left behind, with its action; none for any other file. */
function outdatedBadge(
  tools: CanvasPageTools | undefined,
  sessionId: string | null,
  relativePath: string | null,
  update: DriftUpdate | null | undefined
): DriftBadgeView | undefined {
  const drift =
    tools && sessionId && relativePath
      ? pageDrift(tools.units, sessionId, artifactRouteRef(relativePath))
      : undefined;
  return drift ? driftBadge(drift, update) : undefined;
}

/** Header subtitles the kind table does not name (Swift `CanvasRenderer.kindLabel`). */
/** A board lives in the chat's own folders; a working-folder page (absolute path) is only a page. */
function canHoldBoard(relativePath: string | null): relativePath is string {
  return relativePath !== null && !isAbsoluteLocalPath(relativePath);
}

const RENDERER_LABELS: Partial<Record<CanvasRenderer, string>> = {
  markdown: uiText("chat.canvas.markdown"),
  table: uiText("chat.canvas.table")
};

/** The header's kind line under the file name. */
function canvasSubtitle(input: {
  missing: boolean;
  isBoard: boolean;
  renderer: CanvasRenderer | null;
  kind: ReturnType<typeof artifactKindOf> | null;
}): string {
  const { missing, isBoard, renderer, kind } = input;
  if (missing) return uiText("chat.canvas.missingFile");
  if (isBoard) return uiText("chat.canvas.whiteboard");
  if (renderer === "html" && kind === "html") return uiText("chat.canvas.htmlPage");
  const rendererLabel = renderer ? RENDERER_LABELS[renderer] : undefined;
  return rendererLabel ?? (kind ? artifactKindLabel(kind) : uiText("chat.canvas.nothingPinned"));
}

/** Static preview fills the card below the header (the HTML frame stretches). */
const PREVIEW_INSET = {
  flex: 1,
  minHeight: 0,
  display: "flex",
  flexDirection: "column",
  padding: "12px 14px"
} as const;
