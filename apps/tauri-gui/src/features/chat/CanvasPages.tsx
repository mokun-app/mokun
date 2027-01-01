import { useEffect, useState, type JSX } from "react";
import { officePreviewCaption, type OfficePreviewView } from "../../domain/office-preview.js";
import { Button } from "../../ui/primitives/Button.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PageSkeleton } from "../../ui/primitives/PageSkeleton.js";
import { paletteFor, radii, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

/** Pages one request asks for (runtime cap `MAX_PREVIEW_IMAGES`). */
export const CANVAS_PAGE_WINDOW = 4;

export type RenderDocumentPages = (
  path: string,
  /** 1-based; absent: the first three. */
  pages?: readonly number[]
) => Promise<OfficePreviewView>;

type PagesState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; view: Extract<OfficePreviewView, { kind: "pages" }>; loadingMore: boolean };

function pageWindow(from: number, total: number): number[] {
  const last = Math.min(total, from + CANVAS_PAGE_WINDOW - 1);
  return Array.from({ length: Math.max(0, last - from + 1) }, (_, index) => from + index);
}

/** PDF / Office: the runtime's page images, the next window on demand. */
export function CanvasPages({
  mode,
  path,
  render,
  revision
}: {
  mode: ThemeMode;
  path: string;
  render: RenderDocumentPages;
  revision: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [state, setState] = useState<PagesState>({ status: "loading" });
  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    void render(path, pageWindow(1, CANVAS_PAGE_WINDOW)).then((view) => {
      if (cancelled) return;
      setState(
        view.kind === "pages"
          ? { status: "ready", view, loadingMore: false }
          : { status: "error", message: view.message }
      );
    });
    return () => {
      cancelled = true;
    };
  }, [path, render, revision]);

  if (state.status === "loading") {
    return <PageSkeleton mode={mode} caption={uiText("chat.canvas.renderingPages")} />;
  }
  if (state.status === "error") {
    return (
      <EmptyState
        mode={mode}
        glyph="warning"
        title={uiText("chat.canvas.noPreview")}
        text={state.message}
      />
    );
  }
  const { view } = state;
  const shown = view.images.length;
  const loadMore = (): void => {
    setState({ ...state, loadingMore: true });
    void render(path, pageWindow(shown + 1, view.pages)).then((next) => {
      setState((current) =>
        current.status !== "ready"
          ? current
          : next.kind === "pages"
            ? {
                status: "ready",
                view: { ...current.view, images: [...current.view.images, ...next.images] },
                loadingMore: false
              }
            : { ...current, loadingMore: false }
      );
    });
  };
  return (
    <div
      aria-label={uiText("chat.canvas.pages")}
      style={{
        flex: 1,
        minHeight: 0,
        overflow: "auto",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 12,
        padding: "16px 16px 24px",
        boxSizing: "border-box"
      }}
    >
      {view.images.map((image) => (
        <img
          key={image.page}
          src={image.src}
          alt={uiText("chat.canvas.page", { page: image.page })}
          style={{
            display: "block",
            width: "100%",
            maxWidth: 900,
            borderRadius: radii.row,
            border: `1px solid ${withAlpha(palette.borderSoft, 0.72)}`,
            background: "#FFFFFF"
          }}
        />
      ))}
      {shown < view.pages ? (
        <Button mode={mode} variant="secondary" disabled={state.loadingMore} onClick={loadMore}>
          {state.loadingMore
            ? uiText("chat.canvas.rendering")
            : uiText("chat.canvas.showMorePages", { shown, total: view.pages })}
        </Button>
      ) : null}
      <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
        {officePreviewCaption(view)}
      </span>
    </div>
  );
}
