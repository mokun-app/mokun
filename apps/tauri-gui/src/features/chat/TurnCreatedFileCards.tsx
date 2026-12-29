/**
 * Files the turn created, as cards under its final answer — Swift
 * `ChatCreatedFileCards`. HTML chat files Open in the Canvas (and offer the
 * Browser); a file the Canvas cannot show Opens with the default app when it is
 * a passive document and is otherwise only shown in its folder. Chat files
 * offer Download (native save dialog), working-folder writes the file
 * manager. A chat page the runtime lists exports for offers Export instead of
 * Download: "Save as file" (its formats) and "Keep working in Mokun" (Open in
 * Design), the Canvas's menu. Labels fold to icons when the row is too narrow;
 * a failed action says so on the card (C5).
 */

import type { JSX } from "react";
import { useState } from "react";
import type { ArtifactEntry, ChatFileRoots } from "../../application/artifact-catalog.js";
import type { TurnCreatedFile } from "../../application/turn-created-files.js";
import { artifactKindIcon, artifactKindLabel } from "../../domain/artifact-kind.js";
import { basename } from "../../domain/workspace-path.js";
import { canOpenInCanvas, canOpenOutsideApp } from "../../domain/canvas-renderer.js";
import {
  useCreatedFileShare,
  useListedUnits,
  type CreatedFileShare
} from "./use-created-file-share.js";
import type { DesignPreviewUnit } from "../../domain/design-catalog.js";
import { useOpenInDesignTarget, type OpenInDesignPort } from "./OpenInDesignPanel.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { IconTile, ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { labeledRowFits, useElementWidth } from "../../ui/primitives/use-element-width.js";
import {
  controlSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  tileSizes,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";

export interface CreatedFileCardActions {
  /** Pins a chat HTML file in the Canvas. */
  openInCanvas: (ref: string) => void;
  /** OS default app (browser for a web page); rejects when the shell refuses. */
  openWithSystem: (diskPath: string) => Promise<void>;
  /** A page in the browser; a chat page's `ref` names it for the runtime's self-contained export. */
  openInBrowser: (diskPath: string, ref?: string) => Promise<void>;
  /** Shows the file in the OS file manager. */
  reveal: (diskPath: string) => Promise<void>;
  /** Native save dialog + copy; resolves the saved path, null when the user cancelled. */
  download: (diskPath: string, displayName: string) => Promise<string | null>;
  /** Capability-plane reveal verb (Show in Finder / Explorer / Files). */
  revealLabel: string;
  /** Open in Design for the displayed chat's pages the runtime lists as openable. */
  openInDesign?: { port: OpenInDesignPort; sessionId: string };
  /** Export for the chat's pages that have export formats; absent: the plain Download. */
  share?: CreatedFileShare;
}

/** Chat surface feed for the cards: the session's file catalog plus the actions. */
export interface CreatedFilesPort extends CreatedFileCardActions {
  artifacts: ReadonlyArray<ArtifactEntry>;
  roots: ChatFileRoots | null;
}

interface CardAction {
  id: string;
  label: string;
  glyph: string;
  prominent?: boolean;
  /** A button of its own (Export's menu) instead of the plain one. */
  node?: JSX.Element;
  run: () => Promise<unknown> | void;
}

function folderName(path: string): string {
  const segments = path.split(/[\\/]/).filter((segment) => segment.length > 0);
  return segments.at(-2) ?? "";
}

/** One whole sentence per action — never a lowercased button label spliced in. */
function createdFileFailure(action: string, name: string): string {
  switch (action) {
    case "reveal":
      return uiText("chat.createdFiles.revealFailed", { name });
    case "download":
      return uiText("chat.createdFiles.downloadFailed", { name });
    case "browser":
      return uiText("chat.createdFiles.browserFailed", { name });
    default:
      return uiText("chat.createdFiles.openFailed", { name });
  }
}

/** The card's buttons in order: Export (or Download / reveal), Browser, Open in Design, Open. */
function createdFileActions(
  file: TurnCreatedFile,
  actions: CreatedFileCardActions,
  shareNode: JSX.Element | null,
  openInDesign: (() => void) | undefined
): CardAction[] {
  const inCanvas = canOpenInCanvas(file.path);
  const reveal: CardAction = {
    id: "reveal",
    label: actions.revealLabel,
    glyph: "folder-open",
    run: () => actions.reveal(file.diskPath)
  };
  const first: CardAction = shareNode
    ? { id: "export", ...uiAction("design.export"), node: shareNode, run: () => undefined }
    : file.inUserFolder
      ? reveal
      : {
          id: "download",
          label: uiText("chat.createdFiles.download"),
          glyph: "download-simple",
          run: () => actions.download(file.diskPath, file.displayName)
        };
  const cardActions: CardAction[] = [first];
  if (inCanvas && file.kind === "html") {
    cardActions.push({
      id: "browser",
      label: uiText("chat.createdFiles.browser"),
      glyph: "compass",
      // A working-folder write has no chat ref; the file itself is copied then.
      run: () => actions.openInBrowser(file.diskPath, file.inUserFolder ? undefined : file.path)
    });
  }
  if (openInDesign && !shareNode) {
    cardActions.push({ id: "design", ...uiAction("design.open"), run: openInDesign });
  }
  if (inCanvas || canOpenOutsideApp(file.diskPath)) {
    cardActions.push({
      id: "open",
      label: uiText("chat.common.open"),
      glyph: inCanvas ? "app-window" : "arrow-square-out",
      prominent: true,
      run: () =>
        inCanvas ? actions.openInCanvas(file.path) : actions.openWithSystem(file.diskPath)
    });
  } else if (first !== reveal) {
    cardActions.push({ ...reveal, prominent: true });
  }
  return cardActions;
}

/** Runs a card's button; what it saved or why it failed is said under the card. */
function useCardRun(displayName: string) {
  const [failure, setFailure] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const run = (action: CardAction): void => {
    setFailure(null);
    setSaved(null);
    const fail = (): void => setFailure(createdFileFailure(action.id, displayName));
    try {
      void Promise.resolve(action.run())
        .then((path) => {
          if (action.id === "download" && typeof path === "string") {
            setSaved(uiText("chat.createdFiles.downloaded", { name: basename(path) }));
          }
        })
        .catch(fail);
    } catch {
      fail();
    }
  };
  return { run, failure, saved };
}

function FileCard({
  mode,
  file,
  actions,
  units
}: {
  mode: ThemeMode;
  file: TurnCreatedFile;
  actions: CreatedFileCardActions;
  units: readonly DesignPreviewUnit[];
}): JSX.Element {
  const palette = paletteFor(mode);
  const { run, failure, saved } = useCardRun(file.displayName);
  const design = useOpenInDesignTarget(mode, actions.openInDesign?.port);
  const [rowRef, rowWidth] = useElementWidth<HTMLDivElement>();
  const toDesign = file.canOpenInDesign ? actions.openInDesign : undefined;
  const openInDesign = toDesign
    ? (): void =>
        design.offer({ sessionId: toDesign.sessionId, ref: file.path, pageName: file.displayName })
    : undefined;
  const sharedCard = useCreatedFileShare({
    mode,
    file,
    share: actions.share,
    units,
    openInDesign
  });
  const cardActions = createdFileActions(file, actions, sharedCard.node, openInDesign);
  const labeled = labeledRowFits(
    cardActions.map((action) => action.label),
    rowWidth === null ? null : rowWidth - 220
  );
  const subtitle = file.inUserFolder
    ? `${artifactKindLabel(file.kind)} · ${folderName(file.path)}`
    : artifactKindLabel(file.kind);
  return (
    <section
      aria-label={file.displayName}
      ref={rowRef}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        padding: "10px 12px",
        borderRadius: radii.tile,
        background: withAlpha(palette.panelBackground, 0.78),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.78)}`
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <IconTile mode={mode} glyph={artifactKindIcon(file.kind)} size={tileSizes.lg} />
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <span
            title={file.displayName}
            style={{
              ...sizeStyle("bodySmall", "semibold"),
              color: palette.ink,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {file.displayName}
          </span>
          <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>{subtitle}</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
          {cardActions.map((action) => {
            const name = `${action.label} ${file.displayName}`;
            if (action.node) return <span key={action.id}>{action.node}</span>;
            return labeled ? (
              <Button
                key={action.id}
                mode={mode}
                variant={action.prominent ? "primary" : "secondary"}
                size="compact"
                aria-label={name}
                title={name}
                onClick={() => run(action)}
                style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
              >
                <PhosphorGlyph id={action.glyph} size={iconSizes.control} />
                {action.label}
              </Button>
            ) : (
              <ToolbarButton
                key={action.id}
                mode={mode}
                label={name}
                title={name}
                glyph={action.glyph}
                size={controlSizes.compactPill}
                onClick={() => run(action)}
                {...(action.prominent ? { style: { color: palette.accent } } : {})}
              />
            );
          })}
        </div>
      </div>
      {design.dialog}
      {failure || sharedCard.error ? (
        <span
          role="status"
          data-selectable=""
          style={{ ...sizeStyle("caption"), color: palette.danger }}
        >
          {failure ?? sharedCard.error}
        </span>
      ) : (saved ?? sharedCard.notice) ? (
        <span
          role="status"
          data-selectable=""
          style={{ ...sizeStyle("caption"), color: palette.inkMuted }}
        >
          {saved ?? sharedCard.notice}
        </span>
      ) : null}
    </section>
  );
}

export function TurnCreatedFileCards({
  mode,
  files,
  actions
}: {
  mode: ThemeMode;
  files: ReadonlyArray<TurnCreatedFile>;
  actions: CreatedFileCardActions;
}): JSX.Element | null {
  const units = useListedUnits(actions.share, files);
  if (files.length === 0) return null;
  return (
    <div data-role="created-files" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {files.map((file) => (
        <FileCard key={file.path} mode={mode} file={file} actions={actions} units={units} />
      ))}
    </div>
  );
}
