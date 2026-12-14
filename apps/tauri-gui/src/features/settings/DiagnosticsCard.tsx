/**
 * Advanced › About: "Export diagnostics" and "Report a problem". The runtime
 * builds an allowlisted bundle (no chats, files or keys), the native save
 * dialog picks where it goes, and the file manager shows it.
 */

import { useState, type JSX } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsButton, SettingsRow } from "./settings-controls.js";
import { exportDiagnostics } from "../../infrastructure/tauri/diagnostics-bridge.js";
import { openExternalUrl } from "../../infrastructure/tauri/desktop-bridge.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";

export const NEW_ISSUE_URL = "https://github.com/mokun-app/mokun/issues/new/choose";

type Status = "idle" | "busy" | "saved" | "failed";

export function DiagnosticsCard({ mode }: { mode: ThemeMode }): JSX.Element {
  const [status, setStatus] = useState<Status>("idle");
  const [failure, setFailure] = useState("");
  const run = async (): Promise<void> => {
    setStatus("busy");
    try {
      setStatus((await exportDiagnostics()) ? "saved" : "idle");
    } catch (error) {
      setFailure(unknownErrorMessage(error));
      setStatus("failed");
    }
  };
  const detail =
    status === "saved"
      ? uiText("diagnostics.exported")
      : status === "failed"
        ? `${uiText("diagnostics.exportFailed")}: ${failure}`
        : uiText("diagnostics.exportDetail");
  return (
    <SettingsPaneCard mode={mode} title={uiText("diagnostics.card")}>
      <SettingsRow mode={mode} title={uiText("diagnostics.exportRow")} detail={detail}>
        <SettingsButton mode={mode} disabled={status === "busy"} onClick={() => void run()}>
          {status === "busy" ? uiText("diagnostics.exporting") : uiText("diagnostics.exportAction")}
        </SettingsButton>
      </SettingsRow>
      <SettingsRow
        mode={mode}
        title={uiText("diagnostics.reportRow")}
        detail={uiText("diagnostics.reportDetail")}
      >
        <SettingsButton mode={mode} onClick={() => void openExternalUrl(NEW_ISSUE_URL)}>
          {uiText("diagnostics.reportAction")}
        </SettingsButton>
      </SettingsRow>
    </SettingsPaneCard>
  );
}
