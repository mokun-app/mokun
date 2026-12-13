/**
 * A chat HTML page, native and interactive: the Design preview's own frame
 * (`DesignPreviewFrame` + `useDesignFrame`) on Rust's `mokun-design:` scheme —
 * the runtime's `/api/artifacts/<sid>/<ref>?view=design` route behind the
 * private token, the page's own folder only, the opaque sandbox origin. The
 * runtime serves the CSP, MIME types and the page agent, so relative assets
 * load and a write or reload keeps the reader's place. The chat Canvas and
 * the inspector preview show pages this way (Swift `ArtifactPageView`); there
 * is no second HTML transport.
 *
 * A link inside the page shows another file of its folder in place (the
 * frame follows it, never navigating back on its own). Select puts the page
 * agent in its `reference` mode: the next click answers `picked` (with the
 * file it happened in), Esc ends it.
 *
 * `useArtifactPage` is the page's host state (the frame, the shown file, the
 * draft); `ArtifactPageView` draws it. A surface that offers more than the
 * page (the chat Canvas: export, devices, deck and film bars) takes the two
 * apart; everything else uses `ArtifactPageFrame`, which is both.
 */

import { useEffect, useState, type JSX } from "react";
import type { DesignPreviewMarker, DesignPreviewMode } from "@mokun/runtime/design-preview-agent";
import {
  useDesignFrame,
  type DesignFrame,
  type DesignFrameInput,
  type DesignFramePort,
  type DesignPickedMessage
} from "../../app/use-design-frame.js";
import type { DesignDraftTarget } from "../../app/use-design-live-views.js";
import { artifactRouteRef } from "../../application/artifact-catalog.js";
import { uiText } from "../../i18n/ui-text.js";
import { DesignPreviewFrame, type DesignPreviewFrameProps } from "../design/DesignPreviewFrame.js";
import type { DesignDevice, DesignZoom, zoomForAgentKey } from "../../domain/design-zoom.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

/** Rust's staging of pages for one runtime connection (absent without the desktop bridge). */
export interface ArtifactPagePort {
  connectionId: string;
  frame: DesignFramePort;
}

/**
 * What a surface that comments on its page and shows its earlier versions
 * tells the frame (the Design preview's own state, `use-design-comments.ts`,
 * `use-design-versions.ts`). It applies to the pinned file only: a file a link
 * led to is not the page those were asked for.
 */
export interface ArtifactPageReview {
  /** The agent's pick mode while a comment is being placed; `none` otherwise. */
  mode: DesignPreviewMode;
  /** The open pins, numbered the way the panel lists them. */
  markers: DesignPreviewMarker[];
  /** The picked element the comment card is open on. */
  selection: string | null;
  /** The earlier version (`runId`) shown in place of the file; null: the file. */
  version: string | null;
  /** Changes when the agent's mode and selection are to be set again (`DesignSelect.syncEpoch`). */
  syncEpoch?: number;
  /** The live edit preview and the text the user types into (`frameEditingProps`); absent: the page has no edit. */
  editing?: Pick<
    DesignFrameInput,
    "previewCss" | "previewAttributes" | "textEditing" | "onTextEdited" | "onTextDone"
  >;
  onPicked: (message: DesignPickedMessage) => void;
  onPickRefused: (reason: "shadow" | "frame") => void;
  /** Esc in the page; true when it closed a layer of the review (a mode, the card, the versions). */
  onEscape: () => boolean;
  /** A link showed another file: the earlier version on screen ends with it. */
  onFollow: () => void;
  /** ⌘Z / ⇧⌘Z typed in the page. */
  onHistoryKey: (direction: "undo" | "redo") => void;
}

export interface ArtifactPageInput {
  /** Absent: no page is shown (the hook stays idle). */
  port: ArtifactPagePort | null;
  sessionId: string;
  /** A chat file ref (`artifacts/…`, `library/…`) or the absolute path of a working-folder file. */
  relativePath: string;
  /** Bumps when the file changes on disk: the page loads again where the reader is. */
  revision?: number;
  /** Bumps on Reload. */
  reloadToken?: number;
  /** Select: the next click in the page picks an element. */
  picking?: boolean;
  /**
   * The pick (untrusted page data) and the file of the folder it happened in; `message.collecting`
   * when the click collected into a selection and left Select on (Shift / Cmd / Ctrl).
   */
  onPicked?: (message: DesignPickedMessage, ref: string) => void;
  /** A collected selection lost its last element in the page. */
  onSelectionEmptied?: () => void;
  /** Changes when Select's mode and selection are to be set again (the host ended or cleared them). */
  pickEpoch?: number;
  /** Esc in the page ended Select. */
  onEscape?: () => void;
  /** Esc in the page with no layer left to close: the pane's own Escape (present, expanded). */
  onLeave?: (() => void) | undefined;
  /** The page Mokun is writing now: shown in place of the file while it streams. */
  draft?: DesignDraftTarget | null;
  /** A zoom key typed into the page (the host decides what it zooms). */
  onZoomKey?: (key: Parameters<typeof zoomForAgentKey>[0]) => void;
  /** Comment pins and an earlier version, for a surface that offers them. */
  review?: ArtifactPageReview | undefined;
}

/** The host state of one shown page. */
export interface ArtifactPage {
  frame: DesignFrame;
  /** The file the frame shows: the pinned one, or the one a link led to from it. */
  shownRef: string;
  /** The frame shows the draft of the page being written. */
  drafting: boolean;
}

const NO_MARKERS: [] = [];
const ignore = (): void => undefined;

export function useArtifactPage(input: ArtifactPageInput): ArtifactPage {
  const { port, sessionId, relativePath, revision = 0, reloadToken = 0, picking = false } = input;
  // The file the frame shows: the pinned one, or the one a link led to from it.
  // A followed file belongs to the pinned file it was reached from, so a switch
  // of the pinned file shows the new one in this very render (never the old page).
  const [followed, setFollowed] = useState<{ from: string; ref: string } | null>(null);
  const pageRef = artifactRouteRef(relativePath);
  const shownRef = followed && followed.from === relativePath ? followed.ref : pageRef;

  const review = input.review && shownRef === pageRef ? input.review : null;

  const frame = useDesignFrame({
    port: port?.frame,
    connectionId: port?.connectionId ?? null,
    page: port
      ? { sessionId, ref: shownRef, ...(shownRef === pageRef ? { modifiedAt: revision } : {}) }
      : null,
    version: review?.version ?? null,
    draft: input.draft ?? null,
    mode: picking ? "reference" : (review?.mode ?? "none"),
    markers: review?.markers ?? NO_MARKERS,
    selection: review?.selection ?? null,
    previewCss: review?.editing?.previewCss ?? null,
    previewAttributes: review?.editing?.previewAttributes,
    textEditing: review?.editing?.textEditing,
    onTextEdited: review?.editing?.onTextEdited,
    onTextDone: review?.editing?.onTextDone,
    syncEpoch: (input.pickEpoch ?? 0) + (review?.syncEpoch ?? 0),
    onPicked: (message) => {
      if (picking) input.onPicked?.(message, shownRef);
      else review?.onPicked(message);
    },
    onSelectionEmptied: input.onSelectionEmptied,
    onEscape: () => {
      if (picking) input.onEscape?.();
      else if (!review?.onEscape()) input.onLeave?.();
    },
    onPickRefused: review?.onPickRefused ?? ignore,
    onZoomKey: (key) => input.onZoomKey?.(key),
    onHistoryKey: (direction) => review?.onHistoryKey(direction),
    onFollow: (ref) => {
      input.review?.onFollow();
      setFollowed({ from: relativePath, ref });
    }
  });

  const { reload } = frame;
  useEffect(() => {
    if (reloadToken > 0) reload();
  }, [reloadToken, reload]);

  return { frame, shownRef, drafting: input.draft != null };
}

export interface ArtifactPageViewProps {
  mode: ThemeMode;
  page: ArtifactPage;
  device?: DesignDevice;
  zoom?: DesignZoom;
  picking?: boolean;
  onLayout?: DesignPreviewFrameProps["onLayout"];
  /** Drawn over the page in its coordinates (the comment card). */
  overlay?: DesignPreviewFrameProps["overlay"];
  /** The user opened this page: it takes the keyboard once it is up. */
  focus?: DesignPreviewFrameProps["focus"];
}

export function ArtifactPageView({
  mode,
  page,
  device = "fit",
  zoom = "fit",
  picking = false,
  onLayout,
  overlay,
  focus
}: ArtifactPageViewProps): JSX.Element {
  const { frame, shownRef, drafting } = page;
  if (frame.error) {
    return (
      <EmptyState
        mode={mode}
        glyph="warning"
        title={uiText("inspector.preview.failed")}
        text={frame.error}
        role="alert"
      />
    );
  }
  return (
    <DesignPreviewFrame
      mode={mode}
      src={frame.src}
      title={shownRef}
      device={device}
      zoom={zoom}
      picking={picking}
      drafting={drafting}
      onAgentMessage={frame.onAgentMessage}
      onPoster={frame.onPoster}
      {...(onLayout ? { onLayout } : {})}
      {...(overlay ? { overlay } : {})}
      {...(focus ? { focus } : {})}
    />
  );
}

export interface ArtifactPageFrameProps extends Omit<ArtifactPageInput, "port"> {
  mode: ThemeMode;
  port: ArtifactPagePort;
  device?: DesignDevice;
}

export function ArtifactPageFrame({ mode, device, ...input }: ArtifactPageFrameProps): JSX.Element {
  const page = useArtifactPage(input);
  return (
    <ArtifactPageView
      mode={mode}
      page={page}
      picking={input.picking ?? false}
      {...(device ? { device } : {})}
    />
  );
}
