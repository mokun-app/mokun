/** Pause or resume, and stop. Stopping deletes what has arrived, so it asks first. */

import type { JSX } from "react";
import type { LocalDownloadRow } from "@mokun/runtime/ipc/browser";
import { uiText } from "../../i18n/ui-text.js";
import { useConfirmAlert } from "../../ui/primitives/AlertDialog.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { downloadStands } from "./local-model-offer.js";
import { diskSize } from "./local-model-text.js";
import type { LocalModels } from "./use-local-models.js";

export function LocalDownloadControls({
  mode,
  download,
  local
}: {
  mode: ThemeMode;
  download: LocalDownloadRow;
  local: LocalModels;
}): JSX.Element {
  const confirm = useConfirmAlert(mode);
  const stands = downloadStands(download);
  const busy = local.busyId === download.id;
  return (
    <span style={{ display: "inline-flex", gap: 4, flexShrink: 0 }}>
      <ToolbarButton
        mode={mode}
        label={uiText(stands ? "localModels.download.resume" : "localModels.download.pause")}
        glyph={stands ? "play" : "pause"}
        disabled={busy}
        onClick={() => local.pauseOrResume(download)}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("localModels.download.stop")}
        glyph="x"
        disabled={busy}
        onClick={() =>
          confirm.ask({
            actionId: "localModel.delete",
            title: uiText("localModels.download.stopTitle"),
            message: uiText("localModels.download.stopMessage", {
              size: diskSize(download.bytes),
              model: download.name
            }),
            confirmLabel: uiText("localModels.download.stopConfirm"),
            keepLabel: uiText("localModels.download.keep"),
            onConfirm: () => local.cancel(download)
          })
        }
      />
      {confirm.element}
    </span>
  );
}
