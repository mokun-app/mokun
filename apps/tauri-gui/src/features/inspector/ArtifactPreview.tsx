/**
 * Artifact preview body. Bytes come from the native scoped-resource bridge
 * (the runtime token never reaches the webview). Images use a revoked blob
 * URL; HTML shows its source or the live page (`ArtifactPageFrame` — the
 * Design preview's frame on the runtime route). Path, type and actions belong
 * to the owner (`ArtifactDetail`, the Canvas header). Loading / error /
 * unsupported states are the shared `EmptyState`.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import type { PreviewHandle, PreviewPayload } from "../../infrastructure/tauri/desktop-bridge.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { SegmentedControl } from "../../ui/primitives/SegmentedControl.js";
import {
  fontStacks,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  roleStyle
} from "../../ui/theme/tokens.js";
import { ArtifactPageFrame, type ArtifactPagePort } from "./ArtifactPageFrame.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";

export interface ArtifactPreviewLoader {
  prepare(sessionId: string, relativePath: string): Promise<PreviewHandle>;
  read(handle: PreviewHandle): Promise<PreviewPayload>;
  close(previewId: string): Promise<void>;
  /** Live HTML pages (`mokun-design:` frames) for this connection. */
  pages?: ArtifactPagePort;
}

export interface ArtifactPreviewProps {
  mode: ThemeMode;
  sessionId: string | null;
  relativePath: string | null;
  /** Null when the native bridge is unavailable (browser dev/tests). */
  loader: ArtifactPreviewLoader | null;
  /**
   * Scroll cap for the compact inspector detail. Omitted (the Canvas) → the
   * preview grows with its content and the full-height card scrolls it.
   */
  maxHeight?: number;
  /** HTML opens on its source (inspector) or the rendered page (Canvas). */
  initialHtmlMode?: "source" | "preview";
}

type PreviewState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; handle: PreviewHandle; objectUrl?: string; text?: string };

/** Blob URL for previewed image bytes (caller revokes); undefined without blob support. */
export function imageObjectUrl(payload: PreviewPayload): string | undefined {
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return undefined;
  return URL.createObjectURL(new Blob([payload.bytes], { type: payload.mimeType }));
}

function decodeBytes(bytes: Uint8Array): string {
  if (typeof TextDecoder === "function") {
    return new TextDecoder().decode(bytes);
  }
  return String.fromCharCode(...Array.from(bytes));
}

export function ArtifactPreview({
  mode,
  sessionId,
  relativePath,
  loader,
  maxHeight,
  initialHtmlMode = "source"
}: ArtifactPreviewProps): JSX.Element | null {
  const palette = paletteFor(mode);
  const [state, setState] = useState<PreviewState>({ status: "idle" });
  const [htmlMode, setHtmlMode] = useState<"source" | "preview">(initialHtmlMode);

  useEffect(() => {
    if (!relativePath || !sessionId || !loader) {
      setState({ status: "idle" });
      return;
    }
    let cancelled = false;
    let openedHandle: PreviewHandle | null = null;
    let openedUrl: string | undefined;
    setState({ status: "loading" });
    setHtmlMode(initialHtmlMode);
    void (async () => {
      try {
        const handle = await loader.prepare(sessionId, relativePath);
        openedHandle = handle;
        if (cancelled) {
          await loader.close(handle.previewId);
          return;
        }
        if (handle.kind === "image") {
          const payload = await loader.read(handle);
          if (cancelled) return;
          openedUrl = imageObjectUrl(payload);
          setState({ status: "ready", handle, ...(openedUrl ? { objectUrl: openedUrl } : {}) });
          return;
        }
        if (handle.kind === "text" || handle.kind === "html") {
          const payload = await loader.read(handle);
          if (cancelled) return;
          setState({ status: "ready", handle, text: decodeBytes(payload.bytes) });
          return;
        }
        setState({ status: "ready", handle });
      } catch (error) {
        if (!cancelled) {
          setState({
            status: "error",
            message: unknownErrorMessage(error, uiText("inspector.preview.failed"))
          });
        }
      }
    })();
    return () => {
      cancelled = true;
      if (openedUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(openedUrl);
      }
      if (openedHandle) void loader.close(openedHandle.previewId);
    };
  }, [loader, sessionId, relativePath, initialHtmlMode]);

  if (!relativePath) return null;

  const sourceBlock = (text: string): JSX.Element => (
    <pre
      aria-label={uiText("inspector.preview.source")}
      style={{
        margin: 0,
        padding: "10px 12px",
        background: withAlpha(palette.panelMuted, 0.54),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.72)}`,
        borderRadius: radii.row,
        fontFamily: fontStacks.mono,
        ...roleStyle("monoCaption", "inherit"),
        color: palette.inkSecondary,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere"
      }}
    >
      {text}
    </pre>
  );

  return (
    <section
      aria-label={uiText("inspector.preview.label")}
      style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}
    >
      {!loader ? (
        <EmptyState
          mode={mode}
          glyph="file"
          title={uiText("inspector.preview.unavailable")}
          text={uiText("inspector.preview.desktopOnly")}
        />
      ) : state.status === "loading" ? (
        <EmptyState mode={mode} glyph="circle-notch" text={uiText("inspector.preview.loading")} />
      ) : state.status === "error" ? (
        <EmptyState
          mode={mode}
          glyph="warning"
          title={uiText("inspector.preview.failed")}
          text={state.message}
          role="alert"
        />
      ) : state.status === "ready" ? (
        <div
          className="cx-fade-in"
          style={
            maxHeight === undefined
              ? { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }
              : { maxHeight, overflow: "auto", minHeight: 0 }
          }
        >
          {state.objectUrl ? (
            <img
              src={state.objectUrl}
              alt={relativePath}
              style={{ display: "block", maxWidth: "100%", borderRadius: radii.row }}
            />
          ) : state.text !== undefined ? (
            state.handle.kind === "html" ? (
              <div
                style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minHeight: 0 }}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <SegmentedControl
                    mode={mode}
                    label={uiText("inspector.preview.htmlView")}
                    value={htmlMode}
                    onChange={setHtmlMode}
                    segments={[
                      {
                        value: "source",
                        label: uiText("inspector.preview.sourceMode"),
                        title: uiText("inspector.preview.sourceMode"),
                        glyph: "code"
                      },
                      {
                        value: "preview",
                        label: uiText("inspector.preview.previewMode"),
                        title: uiText("inspector.preview.previewMode"),
                        glyph: "file-html"
                      }
                    ]}
                  />
                </div>
                {htmlMode === "preview" ? (
                  loader.pages && sessionId ? (
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        ...(maxHeight === undefined ? { flex: 1, minHeight: 0 } : { height: 420 }),
                        border: `1px solid ${withAlpha(palette.borderSoft, 0.72)}`,
                        borderRadius: radii.row,
                        overflow: "hidden"
                      }}
                    >
                      <ArtifactPageFrame
                        mode={mode}
                        port={loader.pages}
                        sessionId={sessionId}
                        relativePath={relativePath}
                      />
                    </div>
                  ) : (
                    sourceBlock(state.text)
                  )
                ) : (
                  sourceBlock(state.text)
                )}
              </div>
            ) : (
              sourceBlock(state.text)
            )
          ) : (
            <EmptyState
              mode={mode}
              glyph="file"
              title={uiText("inspector.preview.none")}
              text={uiText("inspector.preview.unsupportedType", {
                mimeType: state.handle.mimeType
              })}
            />
          )}
        </div>
      ) : null}
    </section>
  );
}
