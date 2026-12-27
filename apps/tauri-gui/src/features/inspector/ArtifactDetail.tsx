/**
 * Detail for one catalog entry in the chat Overview (Swift `ArtifactDetail`): the title and one
 * summary line (type · size · updated), then flat sections on the panel ladder — Preview (the open
 * actions beside its title), File (the path and the rest of the actions) and a collapsed Details.
 * An artifact already open in the Canvas is not previewed twice — its section says so and focuses the
 * canvas instead. Session artifacts offer "Promote to project", library entries "Remove from library"
 * (the panel confirms). File actions never wrap: labeled while they fit, icon-only otherwise.
 */

import type { JSX } from "react";
import { useState } from "react";
import {
  isChatFileRef,
  type ArtifactCategory,
  type ArtifactEntry
} from "../../application/artifact-catalog.js";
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
import { uiText } from "../../i18n/ui-text.js";
import { abbreviateHomePath } from "../../domain/abbreviate-home-path.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PanelSection, PanelSectionHeader, PanelStack } from "../../ui/primitives/PanelList.js";
import { IconTile, ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { labeledRowFits, useElementWidth } from "../../ui/primitives/use-element-width.js";
import { tierStyle } from "../../ui/theme/hierarchy.js";
import {
  controlSizes,
  fontStacks,
  iconSizes,
  paletteFor,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { ArtifactPreview, type ArtifactPreviewLoader } from "./ArtifactPreview.js";
import { OfficePagePreview } from "./OfficePagePreview.js";
import { isOfficePreviewKind, type OfficePreviewView } from "../../domain/office-preview.js";
import { canOpenInCanvas, canOpenOutsideApp } from "../../domain/canvas-renderer.js";
import { formatLocale } from "../../domain/ui-locale.js";
import { marginBox } from "../../ui/theme/logical-box.js";

export interface ArtifactDetailActions {
  sessionId: string | null;
  loader: ArtifactPreviewLoader | null;
  /** Path currently shown in the Canvas (null when the canvas is closed). */
  canvasPath?: string | null | undefined;
  /** Brings the canvas to the front (exclusive layouts) instead of re-previewing. */
  onFocusCanvas?: (() => void) | undefined;
  /** Opens a created HTML artifact in the Canvas. */
  onOpenCanvas?: ((path: string) => void) | undefined;
  /** Opens / reveals an on-disk file with the OS (Rust containment-validated). */
  onOpen?: ((path: string) => void) | undefined;
  onReveal?: ((path: string) => void) | undefined;
  /** Copies a session artifact (`artifacts/…`, `skill_output/…`) into the project library. */
  onPromote?: ((path: string) => void) | undefined;
  /** Removes a `library/…` entry (callers confirm first). */
  onRemoveFromLibrary?: ((path: string) => void) | undefined;
  /** Capability-plane reveal verb (Finder / Explorer / Files). */
  revealLabel?: string | undefined;
  /** User home for `~` abbreviation. */
  homeDir?: string | undefined;
  /** Word / Excel / PowerPoint: the runtime's rendered first pages (renderDocumentPreview). */
  renderDocumentPages?: ((path: string) => Promise<OfficePreviewView>) | undefined;
}

export interface ArtifactDetailProps extends ArtifactDetailActions {
  mode: ThemeMode;
  entry: ArtifactEntry;
}

/** The inspector column is compact — the Canvas shows the uncapped preview. */
const INSPECTOR_PREVIEW_MAX_HEIGHT = 360;

/** The actions that open the file; they sit in the Preview header, the rest in File. */
const OPENERS: ReadonlySet<string> = new Set(["canvas", "open"]);

const ELLIPSIS = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;

function categoryLabel(category: ArtifactCategory): string {
  return uiText(`inspector.category.${category}`);
}

function updatedLabel(modifiedAt: number): string | null {
  if (!(modifiedAt > 0)) return null;
  try {
    return new Intl.DateTimeFormat(formatLocale, {
      dateStyle: "medium",
      timeStyle: "short"
    }).format(new Date(modifiedAt));
  } catch {
    return null;
  }
}

/** "HTML · 2 KB · Sep 29, 2026, 10:04" — unknown parts drop out. */
export function artifactSummaryLine(
  entry: Pick<ArtifactEntry, "path" | "size" | "modifiedAt">
): string {
  const parts = [artifactKindLabel(artifactKindOf(entry.path))];
  if (entry.size > 0) parts.push(artifactSizeLabel(entry.size));
  const updated = updatedLabel(entry.modifiedAt);
  if (updated) parts.push(updated);
  return parts.join(" · ");
}

interface DetailAction {
  id: string;
  label: string;
  tooltip: string;
  glyph: string;
  run: () => void;
}

export function ArtifactDetail({
  mode,
  entry,
  sessionId,
  loader,
  canvasPath = null,
  onFocusCanvas,
  onOpenCanvas,
  onOpen,
  onReveal,
  revealLabel,
  homeDir,
  renderDocumentPages,
  onPromote,
  onRemoveFromLibrary
}: ArtifactDetailProps): JSX.Element {
  const palette = paletteFor(mode);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [actionsRef, actionsWidth] = useElementWidth<HTMLDivElement>();
  const category = artifactCategory(entry);
  const kind = artifactKindOf(entry.path);
  // Refs preview through the scoped bridge; absolute paths (legacy uploads,
  // working-folder writes) leave the app.
  const previewable = isChatFileRef(entry.path);
  // Uploads, working-folder writes and library files live where the user keeps them.
  const onDisk = category === "uploaded" || isLibraryArtifact(entry) || entry.origin === "folder";
  const diskPath = artifactDiskPath(entry);
  const inCanvas = canvasPath !== null && canvasPath === entry.path;

  const actions: DetailAction[] = [];
  if (previewable && canOpenInCanvas(entry.path) && onOpenCanvas && !inCanvas) {
    actions.push({
      id: "canvas",
      label: uiText("inspector.detail.openInCanvas"),
      tooltip: uiText("inspector.detail.openInCanvas"),
      glyph: "grid-corners",
      run: () => onOpenCanvas(entry.path)
    });
  }
  if (onDisk && diskPath && onOpen && canOpenOutsideApp(diskPath)) {
    actions.push({
      id: "open",
      label: uiText("inspector.artifact.open"),
      tooltip: uiText("inspector.detail.openTooltip"),
      glyph: "arrow-square-out",
      run: () => onOpen(diskPath)
    });
  }
  if (onDisk && diskPath && onReveal) {
    actions.push({
      id: "reveal",
      label: uiText("inspector.artifact.reveal"),
      tooltip: revealLabel ?? uiText("inspector.artifact.reveal"),
      glyph: "folder-open",
      run: () => onReveal(diskPath)
    });
  }
  if (onPromote && canPromoteArtifact(entry)) {
    const label = entry.promoted
      ? uiText("inspector.artifact.updateLibrary")
      : uiText("inspector.artifact.promote");
    actions.push({
      id: "promote",
      label,
      tooltip: entry.promoted
        ? uiText("inspector.detail.updateLibraryTooltip")
        : uiText("inspector.detail.promoteTooltip"),
      glyph: "books",
      run: () => onPromote(entry.path)
    });
  }
  if (onRemoveFromLibrary && isLibraryArtifact(entry)) {
    actions.push({
      id: "remove-library",
      label: uiText("inspector.detail.remove"),
      tooltip: uiText("inspector.artifact.removeFromLibrary"),
      glyph: "minus-circle",
      run: () => onRemoveFromLibrary(entry.path)
    });
  }
  actions.push({
    id: "copy",
    label: uiText("inspector.artifact.copyPath"),
    tooltip: uiText("inspector.artifact.copyPath"),
    glyph: "copy",
    run: () => void navigator.clipboard?.writeText(diskPath ?? entry.path).catch(() => {})
  });
  const accessoryActions = actions.filter((action) => OPENERS.has(action.id));
  const fileActions = actions.filter((action) => !OPENERS.has(action.id));
  const labeled = labeledRowFits(
    fileActions.map((action) => action.label),
    actionsWidth
  );
  const details = [
    [uiText("inspector.detail.origin"), categoryLabel(category)],
    [uiText("inspector.detail.source"), entry.source],
    ...(entry.promoted
      ? [[uiText("inspector.detail.library"), uiText("inspector.detail.libraryCopy")]]
      : [])
  ];
  const actionName = (action: DetailAction): string =>
    uiText("inspector.detail.actionTarget", { action: action.tooltip, name: entry.displayName });
  const tintOf = (action: DetailAction): string =>
    action.id === "canvas" ? palette.accent : palette.inkSecondary;

  return (
    <div
      role="region"
      aria-label={uiText("inspector.detail.label", { name: entry.displayName })}
      data-selectable=""
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 14,
        padding: 14,
        overflowY: "auto",
        flex: 1,
        minHeight: 0
      }}
    >
      <header style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
        <IconTile mode={mode} glyph={artifactKindIcon(kind)} />
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <span title={entry.displayName} style={{ ...tierStyle(mode, "title"), ...ELLIPSIS }}>
            {entry.displayName}
          </span>
          <span style={{ ...tierStyle(mode, "detail"), ...ELLIPSIS }}>
            {artifactSummaryLine(entry)}
          </span>
        </div>
      </header>
      <PanelStack mode={mode}>
        {inCanvas ? (
          <PanelSection label={uiText("inspector.detail.inCanvas")}>
            <PanelSectionHeader mode={mode} title={uiText("inspector.detail.inCanvas")} />
            {onFocusCanvas ? (
              <div>
                <Button mode={mode} variant="secondary" size="medium" onClick={onFocusCanvas}>
                  {uiText("inspector.detail.showCanvas")}
                </Button>
              </div>
            ) : null}
          </PanelSection>
        ) : (
          <PanelSection label={uiText("inspector.detail.filePreview")}>
            <PanelSectionHeader
              mode={mode}
              title={uiText("inspector.preview.previewMode")}
              accessory={
                accessoryActions.length === 0 ? null : (
                  <span style={{ display: "inline-flex", gap: 2 }}>
                    {accessoryActions.map((action) => (
                      <ToolbarButton
                        key={action.id}
                        mode={mode}
                        label={actionName(action)}
                        title={action.tooltip}
                        glyph={action.glyph}
                        onClick={action.run}
                        style={{ color: tintOf(action) }}
                      />
                    ))}
                  </span>
                )
              }
            />
            {!previewable ? (
              /* Absolute paths are outside the scoped preview bridge. */
              <EmptyState
                mode={mode}
                glyph={artifactKindIcon(kind)}
                text={uiText("inspector.detail.noPreview")}
              />
            ) : renderDocumentPages && isOfficePreviewKind(kind) ? (
              <OfficePagePreview
                mode={mode}
                path={diskPath ?? entry.path}
                render={renderDocumentPages}
              />
            ) : (
              <ArtifactPreview
                mode={mode}
                sessionId={sessionId}
                relativePath={entry.path}
                loader={loader}
                maxHeight={INSPECTOR_PREVIEW_MAX_HEIGHT}
              />
            )}
          </PanelSection>
        )}
        <PanelSection label={uiText("inspector.detail.file")}>
          <PanelSectionHeader mode={mode} title={uiText("inspector.detail.file")} />
          <div
            title={entry.path}
            style={{
              ...tierStyle(mode, "detail"),
              fontFamily: fontStacks.mono,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
              overflowWrap: "anywhere",
              wordBreak: "break-all"
            }}
          >
            {abbreviateHomePath(entry.path, homeDir)}
          </div>
          <div
            ref={actionsRef}
            style={{ display: "flex", gap: 8, minWidth: 0, flexWrap: "nowrap", overflow: "hidden" }}
          >
            {fileActions.map((action) =>
              labeled ? (
                <Button
                  key={action.id}
                  mode={mode}
                  variant="secondary"
                  size="medium"
                  title={action.tooltip}
                  aria-label={actionName(action)}
                  onClick={action.run}
                  style={{ flexShrink: 0, gap: 6, color: tintOf(action) }}
                >
                  <PhosphorGlyph id={action.glyph} size={iconSizes.inline} />
                  {action.label}
                </Button>
              ) : (
                <ToolbarButton
                  key={action.id}
                  mode={mode}
                  label={actionName(action)}
                  title={action.tooltip}
                  glyph={action.glyph}
                  size={controlSizes.compactPill}
                  onClick={action.run}
                  style={{ color: tintOf(action) }}
                />
              )
            )}
          </div>
        </PanelSection>
        <PanelSection label={uiText("inspector.detail.details")}>
          <PanelSectionHeader
            mode={mode}
            title={uiText("inspector.detail.details")}
            open={detailsOpen}
            onToggle={() => setDetailsOpen((open) => !open)}
          />
          {detailsOpen ? (
            <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {details.map(([label, value]) => (
                <div key={label} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <dt style={{ ...tierStyle(mode, "detail"), flexShrink: 0 }}>{label}</dt>
                  <dd
                    title={value}
                    style={{
                      ...marginBox("0", "auto", "0"),
                      minWidth: 0,
                      ...tierStyle(mode, "row"),
                      ...ELLIPSIS
                    }}
                  >
                    {value}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
        </PanelSection>
      </PanelStack>
    </div>
  );
}
