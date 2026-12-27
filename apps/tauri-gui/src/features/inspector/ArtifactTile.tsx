/**
 * File row of the chat Overview and the project library, a `PanelListRow`: a
 * neutral icon tile (image files show a thumbnail through the scoped preview
 * bridge), the name (middle ellipsis), "kind · size" and a trailing tag
 * ("In Canvas" / "In library"). The context menu offers Open, Reveal (files on disk), Promote
 * to project (session artifacts), Open in Design (pages the runtime offers),
 * Remove from library (library entries) and Copy path.
 */

import type { JSX, MouseEvent } from "react";
import { useEffect, useRef, useState } from "react";
import { isChatFileRef, type ArtifactEntry } from "../../application/artifact-catalog.js";
import {
  artifactCategory,
  artifactDiskPath,
  canPromoteArtifact,
  isLibraryArtifact
} from "../../application/artifact-scopes.js";
import {
  artifactKindIcon,
  artifactKindLabel,
  artifactKindOf,
  artifactSizeLabel
} from "../../domain/artifact-kind.js";
import { canOpenOutsideApp } from "../../domain/canvas-renderer.js";
import { handedOffLabel } from "../../domain/design-handoff-source.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { Chip } from "../../ui/primitives/Chip.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { PanelListRow, PanelTile } from "../../ui/primitives/PanelList.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { imageObjectUrl, type ArtifactPreviewLoader } from "./ArtifactPreview.js";

/** Thumbnail blob URL for an image ref the scoped preview bridge serves. */
function useArtifactThumbnail(
  loader: ArtifactPreviewLoader | null,
  sessionId: string | null,
  path: string,
  enabled: boolean
): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!enabled || !loader || !sessionId) return;
    let cancelled = false;
    let previewId: string | null = null;
    let objectUrl: string | undefined;
    void (async () => {
      try {
        const handle = await loader.prepare(sessionId, path);
        previewId = handle.previewId;
        if (cancelled || handle.kind !== "image") return;
        const payload = await loader.read(handle);
        if (cancelled) return;
        objectUrl = imageObjectUrl(payload);
        if (objectUrl) setUrl(objectUrl);
      } catch {
        // No thumbnail: the tile keeps its kind glyph.
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (previewId) void loader.close(previewId).catch(() => undefined);
    };
  }, [loader, sessionId, path, enabled]);
  return url;
}

/** Keeps the extension visible: head ellipsizes, the last characters stay. */
function MiddleEllipsis({ text }: { text: string }): JSX.Element {
  const tailLength = Math.min(8, Math.max(0, text.length - 4));
  const head = text.length > 12 ? text.slice(0, text.length - tailLength) : text;
  const tail = text.length > 12 ? text.slice(text.length - tailLength) : "";
  return (
    <span style={{ display: "flex", minWidth: 0, whiteSpace: "nowrap" }}>
      <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{head}</span>
      {tail ? <span style={{ flexShrink: 0 }}>{tail}</span> : null}
    </span>
  );
}

export interface ArtifactTileProps {
  mode: ThemeMode;
  entry: ArtifactEntry;
  inCanvas: boolean;
  sessionId: string | null;
  loader: ArtifactPreviewLoader | null;
  onActivate: (entry: ArtifactEntry) => void;
  onOpen?: ((path: string) => void) | undefined;
  onReveal?: ((path: string) => void) | undefined;
  revealLabel?: string | undefined;
  /** Copies a session artifact into the project library. */
  onPromote?: ((path: string) => void) | undefined;
  /** Asks where to open the page as a design; offered only for pages the runtime lists as openable. */
  onOpenInDesign?: ((entry: ArtifactEntry) => void) | undefined;
  /** Asks to remove a project-library entry (the caller confirms). */
  onRemoveFromLibrary?: ((path: string) => void) | undefined;
  /** Extra line under the size (the Library page: the chat / project it came from). */
  caption?: string | null | undefined;
  /** Label of the menu's Open item (the Library page: "Open in Canvas"). */
  openLabel?: string | undefined;
  /** Extra menu items after Open / Reveal (the Library page: "Go to chat"). */
  menuEntries?: MenuEntry[] | undefined;
}

interface TileMenuInput {
  entry: ArtifactEntry;
  openLabel: string;
  revealLabel: string | undefined;
  onDisk: boolean;
  diskPath: string | null;
  onOpen: ((path: string) => void) | undefined;
  onActivate: (entry: ArtifactEntry) => void;
  onReveal: ((path: string) => void) | undefined;
  extraEntries: MenuEntry[];
  /** Each action is offered only when its callback is given. */
  onOpenInDesign: ((entry: ArtifactEntry) => void) | undefined;
  onPromote: ((path: string) => void) | undefined;
  onRemoveFromLibrary: ((path: string) => void) | undefined;
}

function artifactTileMenuEntries(input: TileMenuInput): MenuEntry[] {
  const { entry, onDisk, diskPath, onOpen, onActivate, onReveal } = input;
  const { onOpenInDesign, onPromote, onRemoveFromLibrary } = input;
  return [
    {
      kind: "item",
      id: "open",
      label: input.openLabel,
      icon: "arrow-square-out",
      onSelect: () =>
        onDisk && diskPath && onOpen && canOpenOutsideApp(diskPath)
          ? onOpen(diskPath)
          : onActivate(entry)
    },
    ...(onDisk && diskPath && onReveal
      ? [
          {
            kind: "item" as const,
            id: "reveal",
            label: input.revealLabel ?? uiText("inspector.artifact.reveal"),
            icon: "folder-open",
            onSelect: () => onReveal(diskPath)
          }
        ]
      : []),
    ...input.extraEntries,
    ...(onOpenInDesign
      ? [
          {
            kind: "item" as const,
            id: "open-in-design",
            label: uiAction("design.open").label,
            icon: uiAction("design.open").glyph,
            onSelect: () => onOpenInDesign(entry)
          }
        ]
      : []),
    ...(onPromote
      ? [
          {
            kind: "item" as const,
            id: "promote",
            label: entry.promoted
              ? uiText("inspector.artifact.updateLibrary")
              : uiText("inspector.artifact.promote"),
            icon: "books",
            onSelect: () => onPromote(entry.path)
          }
        ]
      : []),
    ...(onRemoveFromLibrary
      ? [
          {
            kind: "item" as const,
            id: "remove-library",
            label: uiText("inspector.artifact.removeFromLibrary"),
            icon: "minus-circle",
            onSelect: () => onRemoveFromLibrary(entry.path)
          }
        ]
      : []),
    { kind: "separator", id: "sep" },
    {
      kind: "item",
      id: "copy",
      label: uiText("inspector.artifact.copyPath"),
      icon: "copy",
      onSelect: () =>
        void navigator.clipboard?.writeText(diskPath ?? entry.path).catch(() => undefined)
    }
  ];
}

export function ArtifactTile({
  mode,
  entry,
  inCanvas,
  sessionId,
  loader,
  onActivate,
  onOpen,
  onReveal,
  revealLabel,
  onPromote,
  onOpenInDesign,
  onRemoveFromLibrary,
  caption,
  openLabel = uiText("inspector.artifact.open"),
  menuEntries: extraEntries = []
}: ArtifactTileProps): JSX.Element {
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const kind = artifactKindOf(entry.path);
  const category = artifactCategory(entry);
  // Uploads, working-folder writes and library files live where the user keeps them.
  const onDisk = category === "uploaded" || isLibraryArtifact(entry) || entry.origin === "folder";
  const diskPath = artifactDiskPath(entry);
  const thumbnail = useArtifactThumbnail(
    loader,
    sessionId,
    entry.path,
    kind === "image" && isChatFileRef(entry.path)
  );
  const kindLabel = artifactKindLabel(kind);
  // A design's hand-off copy says where it came from when the caller names no caption.
  const line = caption ?? (entry.handedOffFrom ? handedOffLabel(entry.handedOffFrom) : null);
  const promotable = onPromote !== undefined && canPromoteArtifact(entry);
  const designable = onOpenInDesign !== undefined && entry.canOpenInDesign === true;
  const removable = onRemoveFromLibrary !== undefined && isLibraryArtifact(entry);

  const menuEntries = artifactTileMenuEntries({
    entry,
    openLabel,
    revealLabel,
    onDisk,
    diskPath,
    onOpen,
    onActivate,
    onReveal,
    extraEntries,
    onOpenInDesign: designable ? onOpenInDesign : undefined,
    onPromote: promotable ? onPromote : undefined,
    onRemoveFromLibrary: removable ? onRemoveFromLibrary : undefined
  });
  const badge = inCanvas
    ? uiText("inspector.artifact.inCanvas")
    : entry.promoted
      ? uiText("inspector.artifact.inLibrary")
      : null;
  const tileLabelKey = inCanvas
    ? "inspector.artifact.tileLabelInCanvas"
    : entry.promoted
      ? "inspector.artifact.tileLabelInLibrary"
      : "inspector.artifact.tileLabel";

  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    setMenuAt({ x: event.clientX, y: event.clientY });
  };

  const size = entry.size > 0 ? `${kindLabel} · ${artifactSizeLabel(entry.size)}` : kindLabel;
  return (
    <>
      <PanelListRow
        mode={mode}
        buttonRef={buttonRef}
        tooltip={entry.path}
        aria-label={uiText(tileLabelKey, { name: entry.displayName, kind: kindLabel })}
        onClick={() => onActivate(entry)}
        onContextMenu={onContextMenu}
        tile={<PanelTile mode={mode} glyph={artifactKindIcon(kind)} image={thumbnail} />}
        title={<MiddleEllipsis text={entry.displayName} />}
        detail={line ? `${size} · ${line}` : size}
        trailing={
          badge ? (
            <span aria-hidden="true" style={{ display: "inline-flex" }}>
              <Chip mode={mode} size="compact">
                {badge}
              </Chip>
            </span>
          ) : null
        }
      />
      {menuAt ? (
        <ContextMenu
          mode={mode}
          label={uiText("inspector.artifact.actions", { name: entry.displayName })}
          x={menuAt.x}
          y={menuAt.y}
          entries={menuEntries}
          anchorRef={buttonRef}
          onClose={() => setMenuAt(null)}
        />
      ) : null}
    </>
  );
}
