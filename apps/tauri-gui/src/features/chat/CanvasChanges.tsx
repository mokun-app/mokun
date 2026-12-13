import { useEffect, useState, type JSX } from "react";
import { fileChangeSummary, type FileChangeView } from "../../domain/file-change.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PageSkeleton } from "../../ui/primitives/PageSkeleton.js";
import { paletteFor, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { ReviewDiff } from "./TurnFilesChangedParts.js";
import { uiText } from "../../i18n/ui-text.js";

export type ReadFileChange = (path: string) => Promise<FileChangeView>;

/**
 * "What changed": the agent's latest change to the pinned file in this chat
 * (runtime `fileChangePreview`) as the review sheet's colored diff.
 */
export function CanvasChanges({
  mode,
  path,
  read,
  revision
}: {
  mode: ThemeMode;
  path: string;
  read: ReadFileChange;
  revision: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [view, setView] = useState<FileChangeView | null>(null);
  useEffect(() => {
    let cancelled = false;
    void read(path).then((next) => {
      if (!cancelled) setView(next);
    });
    return () => {
      cancelled = true;
    };
  }, [path, read, revision]);
  if (view === null) return <PageSkeleton mode={mode} caption={uiText("chat.canvas.comparing")} />;
  if (view.kind === "error") {
    return (
      <EmptyState
        mode={mode}
        glyph="clock-counter-clockwise"
        title={uiText("chat.canvas.noChangesToShow")}
        text={view.message}
      />
    );
  }
  const { change } = view;
  if (change.created) {
    return (
      <EmptyState
        mode={mode}
        glyph="sparkle"
        title={uiText("chat.canvas.newInThisChat")}
        text={fileChangeSummary(change)}
      />
    );
  }
  if (!change.diff.includes("@@")) {
    return (
      <EmptyState
        mode={mode}
        glyph="check-circle"
        title={uiText("chat.canvas.noDifferences")}
        text={fileChangeSummary(change)}
      />
    );
  }
  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
      <span
        style={{
          flexShrink: 0,
          padding: "8px 14px",
          ...sizeStyle("caption"),
          color: palette.inkMuted,
          borderBottom: `1px solid ${withAlpha(palette.borderSoft, 0.75)}`
        }}
      >
        {fileChangeSummary(change)}
      </span>
      <div
        aria-label={uiText("chat.canvas.whatChanged")}
        data-selectable=""
        style={{ flex: 1, minHeight: 0, overflow: "auto", padding: 12 }}
      >
        <ReviewDiff mode={mode} diff={change.diff} maxHeight={null} />
      </div>
    </div>
  );
}
