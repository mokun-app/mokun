/**
 * The chip over the page while several elements are collected (Shift-, Cmd-
 * or Ctrl-click in a pick mode): how many, "Ask in chat" to hand them over
 * as one reference, a sentence for the quick edit, Cancel (or Escape) to drop them. It sits at the bottom
 * of the drawn page, so it never covers the elements being picked. Shared by
 * the Design preview and the chat Canvas.
 */

import { useState, type CSSProperties, type JSX, type KeyboardEvent, type ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { Button } from "../../ui/primitives/Button.js";
import { menuSurfaceStyle } from "../../ui/primitives/Menu.js";
import { paletteFor, type ThemeMode, layers, sizeStyle } from "../../ui/theme/tokens.js";
import { DesignQuickEditField, type QuickEditRun } from "./DesignQuickEdit.js";
import type { DesignFrameGeometry } from "./DesignPreviewFrame.js";
import { InlineError } from "../../ui/primitives/InlineError.js";

/**
 * Space between the chip and the bottom edge of the drawn page.
 * @provenance design
 */
const CHIP_EDGE_GAP = 12;

export interface DesignCollection {
  /** Elements collected so far. */
  count: number;
  /** Resolves to a reason when the elements could not become a reference; null: they did. */
  ask: () => Promise<string | null>;
  /** The quick edit of the collection; absent: the chip only asks in chat. */
  quickEdit?: QuickEditRun | undefined;
  cancel: () => void;
}

function chipStyle(mode: ThemeMode, fitted: DesignFrameGeometry["fitted"]): CSSProperties {
  return {
    ...menuSurfaceStyle(mode),
    minWidth: 0,
    position: "absolute",
    left: fitted.left + fitted.width / 2,
    top: fitted.top + fitted.height - CHIP_EDGE_GAP,
    transform: "translate(-50%, -100%)",
    boxSizing: "border-box",
    maxWidth: Math.max(0, fitted.width - 2 * CHIP_EDGE_GAP),
    padding: "6px 8px 6px 12px",
    display: "flex",
    alignItems: "center",
    gap: 8,
    zIndex: layers.raised
  };
}

export function DesignCollectionChip(props: {
  mode: ThemeMode;
  collection: DesignCollection;
  fitted: DesignFrameGeometry["fitted"];
}): JSX.Element {
  const { mode, collection, fitted } = props;
  const palette = paletteFor(mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    collection.cancel();
  };
  return (
    <div
      role="group"
      aria-label={uiText("design.select.collected", { count: collection.count })}
      onKeyDown={onKeyDown}
      className="cx-fade-in"
      style={chipStyle(mode, fitted)}
    >
      <span
        title={uiText("design.select.collectedTitle")}
        style={{ ...sizeStyle("label"), color: palette.ink, whiteSpace: "nowrap" }}
      >
        {uiText("design.select.collected", { count: collection.count })}
      </span>
      {collection.quickEdit ? (
        <DesignQuickEditField mode={mode} run={collection.quickEdit} />
      ) : null}
      {error ? <InlineError mode={mode}>{error}</InlineError> : null}
      <Button mode={mode} size="compact" variant="ghost" onClick={collection.cancel}>
        {uiText("design.common.cancel")}
      </Button>
      <Button
        mode={mode}
        size="compact"
        variant="primary"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void collection
            .ask()
            .then(setError)
            .finally(() => setBusy(false));
        }}
      >
        {uiText("design.select.ask")}
      </Button>
    </div>
  );
}

/** The chip as the frame's overlay; null while nothing is collected. */
export function collectionOverlay(
  mode: ThemeMode,
  collection: DesignCollection | null
): ((geometry: DesignFrameGeometry) => ReactNode) | null {
  return collection
    ? ({ fitted }) => <DesignCollectionChip mode={mode} collection={collection} fitted={fitted} />
    : null;
}
