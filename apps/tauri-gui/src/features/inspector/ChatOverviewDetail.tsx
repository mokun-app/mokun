/**
 * The Overview's drill-in: a file's detail behind an "‹ Overview" back row, and the confirm
 * dialog every library removal goes through.
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import type { ArtifactEntry } from "../../application/artifact-catalog.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { AlertDialog } from "../../ui/primitives/AlertDialog.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { paletteFor, type ThemeMode, iconSizes, sizeStyle } from "../../ui/theme/tokens.js";
import { ArtifactDetail, type ArtifactDetailActions } from "./ArtifactDetail.js";

export function RemoveLibraryDialog({
  mode,
  name,
  onCancel,
  onConfirm
}: {
  mode: ThemeMode;
  name: string;
  onCancel: () => void;
  onConfirm: () => void;
}): JSX.Element {
  return (
    <AlertDialog
      mode={mode}
      title={uiText("inspector.overview.removeTitle", { name })}
      message={uiText("inspector.overview.removeMessage")}
      actions={[
        { label: uiText("inspector.dialog.cancel"), role: "cancel", onSelect: onCancel },
        {
          label: uiText("inspector.detail.remove"),
          role: "destructive",
          actionId: "library.remove",
          onSelect: onConfirm
        }
      ]}
      onDismiss={onCancel}
    />
  );
}

export function OverviewDetail({
  mode,
  entry,
  onBack,
  ...detail
}: ArtifactDetailActions & {
  mode: ThemeMode;
  entry: ArtifactEntry;
  onBack: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      className="cx-fade-in"
      style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}
    >
      <PaneHeader
        mode={mode}
        divider="section"
        actions={
          <span
            title={entry.displayName}
            style={{
              minWidth: 0,
              ...sizeStyle("caption", "semibold"),
              color: palette.inkMuted,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {entry.displayName}
          </span>
        }
      >
        <button
          type="button"
          title={uiText("inspector.overview.back")}
          onClick={onBack}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            padding: 0,
            ...sizeStyle("label", "semibold"),
            color: palette.accent
          }}
        >
          <PhosphorGlyph id="caret-left" size={iconSizes.caption} />
          {uiText("inspector.overview.title")}
        </button>
      </PaneHeader>
      <ArtifactDetail mode={mode} entry={entry} {...detail} />
    </div>
  );
}
