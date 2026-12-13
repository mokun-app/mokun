/**
 * The chat Canvas in the companion slot (`ChatCanvasPane`), out of `App.tsx`:
 * the pinned file of the displayed chat with the inspector's readers (pages,
 * tables, changes, transcripts) and the staged media port. Hidden — not
 * unmounted — while another companion (editor, browser) has the slot.
 */

import { useMemo, type ReactNode } from "react";
import { ChatCanvasPane, type ChatCanvasPaneProps } from "../features/chat/ChatCanvasPane.js";
import type { WhiteboardHostDeps } from "../features/chat/whiteboard/tauri-whiteboard-host.js";
import type { ArtifactPreviewLoader } from "../features/inspector/ArtifactPreview.js";
import { saveArtifactExport } from "../infrastructure/tauri/design-bridge.js";
import {
  desktopBridgeAvailable,
  releaseMediaStream,
  stageMediaStream
} from "../infrastructure/tauri/desktop-bridge.js";
import { windowFullscreen } from "../infrastructure/tauri/window-chrome.js";
import { artifactRouteRef, isAbsoluteLocalPath } from "../application/artifact-catalog.js";
import { canvasFiles, canvasPinMissing } from "../domain/canvas-files.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { InspectorCommands } from "./use-inspector-commands.js";
import type { ChatStore } from "../application/chat-store.js";
import { canvasOpenInDesign } from "./chat-open-in-design.js";
import { pinnedDraft } from "../features/chat/use-canvas-html-page.js";
import { useCanvasPageKind } from "./use-canvas-page-kind.js";
import { useCanvasPageReview } from "./use-canvas-page-review.js";
import { pageHas } from "../ui/actions/ui-page-kinds.js";
import { useCanvasPageTools } from "./use-canvas-page-tools.js";
import type { OpenInDesignPort } from "../features/chat/OpenInDesignPanel.js";
import type { CanvasAsk, CanvasQuickEdit } from "../features/chat/use-canvas-reference-pick.js";
import type { FrameFocusWish } from "../features/design/use-design-frame-stack.js";
import { quickEditIds, requestQuickEdit } from "./design-quick-edit.js";
import { useProvenanceChip } from "./provenance-context.js";
import { compareRunner } from "../features/chat/use-canvas-compare.js";
import { runtimeCompareAddresses } from "../features/chat/compare-addresses.js";
import { askRecentPages } from "./workbench-actions.js";

export interface ChatCanvasNodeInput {
  theme: ThemeMode;
  /** Canvas open (Chat tab, or a code workspace's HTML page in the Code tab). */
  open: boolean;
  /** Code: the pin is a workspace file and its change feed is the page's revision. */
  surface: "chat" | "code";
  workspaceFilesRevision: number;
  /** The companion slot shows the Canvas (not the editor / browser). */
  visible: boolean;
  sessionId: string | null;
  path: string | null;
  loader: ArtifactPreviewLoader | null;
  whiteboard: WhiteboardHostDeps | undefined;
  inspectorCommands: InspectorCommands;
  expanded: boolean;
  allowsSplit: boolean;
  onToggleExpanded: () => void;
  onClose: () => void;
  /** The user opened the page: it takes the keyboard once it is up. */
  focus: FrameFocusWish;
  /** Pins another file of the chat in the Canvas (the title's switch menu). */
  openFile: (path: string) => void;
  /** Ask in chat from a Canvas page: the runtime admits the pick, the composer adopts the chip. */
  chatStore: ChatStore;
  adoptReference: (result: unknown) => { ok: true } | { ok: false; reason: string };
  /** A run is going in the displayed chat (the page listing is re-read when it ends). */
  generating: boolean;
  /** The workspace a code page lies in (its Open in Design seed is relative to it); null: none. */
  workspaceRoot: string | null;
  /** "Open in Design" for the pinned page. */
  openInDesign: OpenInDesignPort;
}

const DESKTOP_MEDIA_STREAM: NonNullable<ChatCanvasPaneProps["mediaStream"]> = {
  stage: stageMediaStream,
  release: releaseMediaStream
};

/** Canvas recordings stream through Rust (`media_stream.rs`); none without the shell. One stable port. */
function mediaStreamPort(): ChatCanvasPaneProps["mediaStream"] {
  return desktopBridgeAvailable() ? DESKTOP_MEDIA_STREAM : undefined;
}

/**
 * Ask in chat for a Canvas page (Swift `ChatCanvasPane.askInChat`): the
 * runtime validates the pick and describes the element (`surface: canvas`),
 * the composer adopts the admitted reference. Resolves to the refusal, or null.
 */
function askInCanvas(
  chatStore: ChatStore,
  sessionId: string,
  adopt: ChatCanvasNodeInput["adoptReference"]
): CanvasAsk {
  return async (ref, message, view) => {
    const outcome = await chatStore.executeRaw(
      "admitDesignElementReference",
      {
        ref,
        element: message.element,
        elements: message.elements ?? [message.element],
        selector: message.selector,
        label: message.label,
        surface: "canvas",
        ...(view ? { view } : {})
      },
      { sessionId }
    );
    const adopted =
      outcome.kind === "ok"
        ? adopt(outcome.result)
        : { ok: false as const, reason: outcome.message };
    return adopted.ok ? null : adopted.reason;
  };
}

/**
 * Quick edit of a collected selection on a Canvas page: the runtime's fast lane
 * writes it as one undoable change, or sends it as an ordinary turn
 * (`design-quick-edit.ts`). Resolves to the failure reason, or null once done.
 */
function quickEditInCanvas(
  chatStore: ChatStore,
  sessionId: string,
  ids: ReturnType<typeof quickEditIds>
): CanvasQuickEdit {
  return async (ref, message, view, sentence) => {
    const request = {
      page: { sessionId, ref },
      elements: message.elements ?? [message.element],
      message: sentence.trim(),
      view,
      surface: "canvas" as const
    };
    const outcome = await requestQuickEdit(chatStore, {
      ...request,
      clientMessageId: ids.idFor(request)
    });
    if (outcome.kind === "failed") return outcome.reason;
    ids.landed(request);
    return null;
  };
}

/** Present's full screen; null outside the desktop shell. One stable function. */
const WINDOW_FULLSCREEN = windowFullscreen() ?? undefined;

export function chatCanvasNode(input: ChatCanvasNodeInput): ReactNode {
  return input.open ? <ChatCanvasHost {...input} /> : null;
}

/** The hooks behind the Canvas page's export, listing, live draft and review. */
function ChatCanvasHost(input: ChatCanvasNodeInput): ReactNode {
  const { inspectorCommands } = input;
  const pinned = inspectorCommands.inspector.artifacts.find((entry) => entry.path === input.path);
  const listedRevision = pinned?.modifiedAt ?? 0;
  const code = input.surface === "code";
  // The catalog is settled once the chat's first listing formed the unread baseline.
  const { artifacts, seenArtifactPaths } = inspectorCommands.inspector;
  const missing = !code && canvasPinMissing(input.path, artifacts, seenArtifactPaths !== null);
  // A workspace page has no listing mtime: the project's change feed reloads it.
  const revision = code ? input.workspaceFilesRevision : listedRevision;
  const pageTools = useCanvasPageTools({
    chatStore: input.chatStore,
    sessionId: input.sessionId,
    revision: listedRevision,
    generating: input.generating,
    listsUnits: !code,
    exportArtifact: saveArtifactExport,
    pinnedRef: input.path ? artifactRouteRef(input.path) : null
  });
  const quickIds = useMemo(quickEditIds, []);
  // The runtime names the page's kind once; its tools are the kind's row in `pageKinds`.
  const facts = useCanvasPageKind({
    chatStore: input.chatStore,
    sessionId: input.sessionId,
    path: input.path,
    stamp: `${revision}:${input.generating}`
  });
  const kind = facts?.kind ?? null;
  const review = useCanvasPageReview({
    chatStore: input.chatStore,
    sessionId: input.sessionId,
    facts,
    units: pageTools.units,
    revision: listedRevision,
    filesRevision: input.workspaceFilesRevision,
    generating: input.generating,
    drafting: facts !== null && pinnedDraft(pageTools, input.sessionId, facts.ref) !== null,
    adoptReference: input.adoptReference,
    visible: input.visible
  });
  const provenance = useProvenanceChip({
    lineage: pinned?.lineage,
    facts: pinned?.lineageFacts,
    sessionId: input.sessionId ?? undefined,
    ref: pinned?.path,
    openPage: input.openFile
  });
  const openInDesign = canvasOpenInDesign({
    sessionId: input.sessionId,
    path: input.path,
    kind,
    workspaceRoot: input.workspaceRoot,
    canOpen: pinned?.canOpenInDesign === true,
    port: input.openInDesign
  });
  return (
    <div style={{ display: input.visible ? "contents" : "none" }}>
      <ChatCanvasPane
        key={input.sessionId ?? ""}
        mode={input.theme}
        sessionId={input.sessionId}
        relativePath={input.path}
        loader={input.loader}
        whiteboard={input.whiteboard}
        renderPages={inspectorCommands.renderDocumentPages}
        readTable={inspectorCommands.readTablePreview}
        readChanges={inspectorCommands.fileChangePreview}
        readTranscript={inspectorCommands.readMediaTranscript}
        mediaStream={mediaStreamPort()}
        diskPath={
          pinned?.absolutePath ??
          (input.path && isAbsoluteLocalPath(input.path) ? input.path : null)
        }
        canvasFiles={code ? undefined : canvasFiles(artifacts)}
        onOpenFile={input.openFile}
        missing={missing}
        revision={revision}
        expanded={input.expanded}
        allowsSplit={input.allowsSplit}
        fullscreen={WINDOW_FULLSCREEN}
        pageTools={pageTools}
        review={review}
        openInDesign={openInDesign}
        askInChat={
          input.sessionId
            ? askInCanvas(input.chatStore, input.sessionId, input.adoptReference)
            : undefined
        }
        quickEdit={
          input.sessionId && pageHas(kind, "edit")
            ? quickEditInCanvas(input.chatStore, input.sessionId, quickIds)
            : undefined
        }
        pageKind={kind}
        provenance={provenance ?? undefined}
        compare={
          input.sessionId && facts && pageHas(kind, "compare")
            ? {
                run: compareRunner(input.chatStore, input.sessionId, facts.ref),
                addresses: runtimeCompareAddresses(
                  (params) => askRecentPages(input.chatStore, params, input.sessionId ?? undefined),
                  input.workspaceRoot
                )
              }
            : undefined
        }
        onToggleExpanded={input.onToggleExpanded}
        focus={input.visible ? input.focus : undefined}
        onClose={input.onClose}
      />
    </div>
  );
}
