/**
 * Export on a created-file card: a chat page the runtime lists export formats
 * for gets the Canvas's menu ("Save as file", then "Keep working in Mokun"
 * with Open in Design) in place of Download. The listing is read once for the
 * cards on screen; the export is the Design tab's own run.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import { designTargetKey, useActionLines } from "../../app/design-action-target.js";
import { useDesignExport } from "../../app/use-design-export.js";
import type { TurnCreatedFile } from "../../application/turn-created-files.js";
import { exportFormatsForPage, type DesignPreviewUnit } from "../../domain/design-catalog.js";
import type { DesignExportArtifact } from "../../domain/design-export.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { shareMenuEntries } from "../design/design-preview-menus.js";
import { useDesignExportChoice } from "../design/use-design-export-choice.js";
import { CanvasMenuButton } from "./CanvasMenuButton.js";

/** What a chat page's Export needs: its export formats (the runtime's listing) and the native save. */
export interface CreatedFileShare {
  sessionId: string;
  connectionId: string | null;
  exportArtifact: DesignExportArtifact;
  /** The chat's artifact folders as the runtime lists them (`listChatArtifactPreviews`). */
  listUnits: (sessionId: string) => Promise<readonly DesignPreviewUnit[]>;
}

const NO_UNITS: readonly DesignPreviewUnit[] = [];
const NO_EXPORT: DesignExportArtifact = async () => null;

/** The chat's page listing, read while a card of a chat page is on screen. */
export function useListedUnits(
  share: CreatedFileShare | undefined,
  files: ReadonlyArray<TurnCreatedFile>
): readonly DesignPreviewUnit[] {
  const [listed, setListed] = useState<{
    sessionId: string;
    units: readonly DesignPreviewUnit[];
  }>();
  const latest = useRef(share);
  latest.current = share;
  const sessionId = share?.sessionId;
  const pages = files
    .filter((file) => file.kind === "html" && !file.inUserFolder)
    .map((file) => file.path)
    .join("\n");
  useEffect(() => {
    const list = latest.current?.listUnits;
    if (!sessionId || !list || pages === "") return;
    let cancelled = false;
    void list(sessionId)
      .then((units) => {
        if (!cancelled) setListed({ sessionId, units });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sessionId, pages]);
  return listed && listed.sessionId === sessionId ? listed.units : NO_UNITS;
}

export interface CardShare {
  /** The Export button of the card, when the page has formats; null: the card keeps its Download. */
  node: JSX.Element | null;
  /** The last export's failure and confirmation, for the line under the card. */
  error: string | null;
  notice: string | null;
}

export function useCreatedFileShare(input: {
  mode: ThemeMode;
  file: TurnCreatedFile;
  share: CreatedFileShare | undefined;
  units: readonly DesignPreviewUnit[];
  /** Open in Design for this page, when the runtime lists it as openable. */
  openInDesign: (() => void) | undefined;
}): CardShare {
  const { mode, file, share, units } = input;
  const lines = useActionLines(designTargetKey({ sessionId: share?.sessionId, ref: file.path }));
  const exporter = useDesignExport({
    connectionId: share?.connectionId ?? null,
    exportArtifact: share?.exportArtifact ?? NO_EXPORT,
    device: "fit",
    lines
  });
  const choice = useDesignExportChoice((format, duration) => {
    if (share)
      exporter.exportPage({ sessionId: share.sessionId, ref: file.path }, format, duration);
  });
  const formats =
    share && file.kind === "html" && !file.inUserFolder
      ? exportFormatsForPage(units, share.sessionId, file.path)
      : null;
  const action = uiAction("design.export");
  const node =
    formats && formats.length > 0 ? (
      <CanvasMenuButton
        mode={mode}
        label={`${action.label} ${file.displayName}`}
        menuLabel={action.label}
        glyph={exporter.exporting ? "circle-notch" : action.glyph}
        entries={shareMenuEntries({
          formats,
          exporting: exporter.exporting !== null,
          onCancel: exporter.cancelExport,
          onExport: choice.choose,
          ...(input.openInDesign ? { onOpenInDesign: input.openInDesign } : {})
        })}
        followUp={
          choice.followUp ? { label: uiText("design.bar.videoLength"), ...choice.followUp } : null
        }
      />
    ) : null;
  return { node, error: lines.error.text, notice: lines.notice.text };
}
