/** What the line over an open design's page says: the first failure of its actions, an export under way, or a confirmation. */

import type { JSX } from "react";
import {
  DesignStatusStrip,
  type DesignStatusNotice
} from "../features/design/DesignStatusStrip.js";
import { uiText } from "../i18n/ui-text.js";
import type { DesignPreviewBarInput } from "./design-preview-bar-node.js";
import type { DesignEdit } from "./use-design-edit.js";
import { useVideoExportLine } from "./use-design-export.js";
import type { DesignPreviewActions } from "./use-design-preview-actions.js";
import type { DesignSelect } from "./use-design-select.js";

export function barNotice(
  actions: Pick<DesignPreviewActions, "notice" | "dismissNotice">,
  select: DesignSelect,
  edits: Pick<DesignEdit, "error" | "dismissError">
): DesignStatusNotice | null {
  if (edits.error) return { text: edits.error, onDismiss: edits.dismissError };
  if (actions.notice)
    return { text: actions.notice, onDismiss: actions.dismissNotice, passing: true };
  if (select.notice) return { text: select.notice, onDismiss: select.dismissNotice, passing: true };
  if (!select.refusal) return null;
  const text = uiText(
    select.refusal === "frame" ? "app.design.pickRefusedFrame" : "app.design.pickRefusedShadow"
  );
  return { text, onDismiss: select.dismissRefusal };
}

/** The first failure of this page's actions, the tab or its versions; dismissing it shows the next. */
function firstFailure(
  entries: ReadonlyArray<{ text: string | null; onDismiss: () => void }>
): { text: string; onDismiss: () => void } | null {
  const failed = entries.find((entry): entry is { text: string; onDismiss: () => void } =>
    Boolean(entry.text)
  );
  return failed ?? null;
}

export function DesignPreviewStatusHost(input: DesignPreviewBarInput): JSX.Element | null {
  const { actions, versions, history, direct, notes } = input;
  const recordingLine = useVideoExportLine(actions.exporting);
  // Presenting shows the page alone, with its own strip.
  if (input.present.presenting) return null;
  return (
    <DesignStatusStrip
      mode={input.theme}
      error={firstFailure([
        { text: actions.error, onDismiss: actions.dismissError },
        input.tabError,
        { text: versions.error, onDismiss: versions.dismissError },
        { text: history.error, onDismiss: history.dismissError },
        { text: direct.error, onDismiss: direct.dismissError },
        { text: notes.error.text, onDismiss: notes.error.dismiss }
      ])}
      progress={
        actions.exporting
          ? {
              text: recordingLine ?? uiText("design.bar.exporting"),
              onCancel: actions.cancelExport
            }
          : null
      }
      notice={barNotice(actions, input.select, input.edits)}
    />
  );
}
