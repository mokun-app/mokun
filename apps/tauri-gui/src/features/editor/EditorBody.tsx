/**
 * Editor body: the engine container (always mounted so documents survive
 * view switches — hidden, never unmounted), the live Markdown / SVG preview
 * beside or instead of it, image previews, the placeholders for loading /
 * refused / failed files, and the empty state.
 */

import type { JSX, MutableRefObject, ReactNode } from "react";
import { artifactSizeLabel } from "../../domain/artifact-kind.js";
import { basename } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { paletteFor, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";
import type { FilePresentation } from "./editor-file-kind.js";
import { FilePlaceholder, ImagePreview, MarkdownPreview } from "./EditorPreviews.js";
import type { EditorTab, EditorViewMode } from "./editor-tabs.js";

export interface EditorBodyProps {
  mode: ThemeMode;
  containerRef: MutableRefObject<HTMLDivElement | null>;
  active: EditorTab | null;
  view: EditorViewMode;
  /** The active text has a preview. */
  previewable: boolean;
  presentation: FilePresentation;
  previewText: string;
  previewSrc: string | null;
  /** The active file's viewer, for a `rendered` presentation. */
  fileView?: ReactNode;
  onOpenExternal?: (() => void) | undefined;
  emptyHint: string;
  onQuickOpen?: (() => void) | undefined;
}

function placeholder(
  mode: ThemeMode,
  tab: EditorTab,
  onOpenExternal: (() => void) | undefined
): JSX.Element | null {
  const content = tab.content;
  switch (content.kind) {
    case "loading":
      return (
        <FilePlaceholder
          mode={mode}
          title={uiText("editor.placeholder.opening")}
          detail={tab.path}
        />
      );
    case "too-large":
      return (
        <FilePlaceholder
          mode={mode}
          title={uiText("editor.placeholder.tooLarge")}
          detail={
            content.sizeBytes !== null
              ? uiText("editor.placeholder.tooLargeDetailSized", {
                  size: artifactSizeLabel(content.sizeBytes)
                })
              : uiText("editor.placeholder.tooLargeDetail")
          }
          onOpenExternal={onOpenExternal}
        />
      );
    case "binary":
      return (
        <FilePlaceholder
          mode={mode}
          title={uiText("editor.placeholder.binary")}
          detail={`${basename(tab.path)}${content.sizeBytes !== null ? ` · ${artifactSizeLabel(content.sizeBytes)}` : ""}`}
          onOpenExternal={onOpenExternal}
        />
      );
    case "error":
      return (
        <FilePlaceholder
          mode={mode}
          title={uiText("editor.placeholder.openFailed", { name: basename(tab.path) })}
          detail={content.message}
          onOpenExternal={onOpenExternal}
        />
      );
    default:
      return null;
  }
}

function FileView({ mode, children }: { mode: ThemeMode; children: ReactNode }): JSX.Element {
  return (
    <div
      style={{
        height: "100%",
        minHeight: 0,
        display: "flex",
        flexDirection: "column",
        background: paletteFor(mode).panelBackground
      }}
    >
      {children}
    </div>
  );
}

function NoFile({
  mode,
  hint,
  onQuickOpen
}: {
  mode: ThemeMode;
  hint: string;
  onQuickOpen: (() => void) | undefined;
}): JSX.Element {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        padding: 24
      }}
    >
      <EmptyState mode={mode} glyph="file-text" title={uiText("editor.empty")} text={hint} />
      {onQuickOpen ? (
        <Button mode={mode} variant="secondary" onClick={onQuickOpen}>
          {uiText("editor.goToFile")}
        </Button>
      ) : null}
    </div>
  );
}

export function EditorBody({
  mode,
  containerRef,
  active,
  view,
  previewable,
  presentation,
  previewText,
  previewSrc,
  fileView,
  onOpenExternal,
  emptyHint,
  onQuickOpen
}: EditorBodyProps): JSX.Element {
  const palette = paletteFor(mode);
  const text = active?.content.kind === "text";
  const unreadable = active?.content.kind === "binary" || active?.content.kind === "too-large";
  const showCode = text && (!previewable || view !== "preview");
  const showPreview = previewable && view !== "code";
  const image = active?.content.kind === "image" ? active.content : null;
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", position: "relative" }}>
      <div
        ref={containerRef}
        aria-label={uiText("editor.label")}
        style={{
          flex: 1,
          minWidth: 0,
          height: "100%",
          overflow: "hidden",
          textAlign: "start",
          display: showCode ? "block" : "none"
        }}
      />
      {showPreview ? (
        <div
          style={{
            flex: 1,
            minWidth: 0,
            height: "100%",
            borderInlineStart:
              view === "split" ? `1px solid ${withAlpha(palette.borderSoft, 0.75)}` : "none"
          }}
        >
          {presentation === "rendered" ? (
            <FileView mode={mode}>{fileView}</FileView>
          ) : presentation === "markdown" ? (
            <MarkdownPreview mode={mode} text={previewText} />
          ) : (
            <ImagePreview
              mode={mode}
              src={previewSrc ?? ""}
              label={active ? basename(active.path) : uiText("editor.preview.svgFallback")}
              sizeBytes={null}
              mimeType="image/svg+xml"
            />
          )}
        </div>
      ) : null}
      {image && active ? (
        <div style={{ flex: 1, minWidth: 0 }}>
          <ImagePreview
            mode={mode}
            src={image.dataUrl}
            label={basename(active.path)}
            sizeBytes={image.sizeBytes}
            mimeType={image.mimeType}
          />
        </div>
      ) : null}
      {active && !text && !image ? (
        <div style={{ flex: 1, minWidth: 0 }}>
          {unreadable && fileView ? (
            <FileView mode={mode}>{fileView}</FileView>
          ) : (
            placeholder(mode, active, onOpenExternal)
          )}
        </div>
      ) : null}
      {active ? null : <NoFile mode={mode} hint={emptyHint} onQuickOpen={onQuickOpen} />}
    </div>
  );
}
