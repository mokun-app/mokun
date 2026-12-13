/**
 * The working folder's recordings inside the index details (Tauri twin of the
 * Mac `FolderTranscriptionSection`): count and length, and the opt-in to make
 * them searchable — only after a confirmation that states the estimated time.
 */

import { useCallback, useEffect, useState, type JSX } from "react";

import {
  folderTranscriptionConfirmMessage,
  folderTranscriptionStateLine,
  folderTranscriptionSummary,
  showsFolderTranscription,
  type FolderTranscriptionPlanView,
  type FolderTranscriptionPort
} from "../../domain/folder-transcription.js";
import { Button } from "../../ui/primitives/Button.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function FolderTranscriptionSection({
  mode,
  port
}: {
  mode: ThemeMode;
  port: FolderTranscriptionPort;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const [plan, setPlan] = useState<FolderTranscriptionPlanView | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async (): Promise<void> => {
    setPlan(await port.load().catch(() => null));
  }, [port]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const setEnabled = async (enabled: boolean): Promise<void> => {
    setConfirming(false);
    setBusy(true);
    const accepted = await port.setEnabled(enabled).catch(() => false);
    setFailed(!accepted);
    await refresh();
    setBusy(false);
  };

  if (!plan || !showsFolderTranscription(plan)) return null;
  const muted = { color: palette.inkMuted, ...sizeStyle("caption") } as const;
  return (
    <div
      data-testid="folder-transcription"
      style={{ display: "flex", flexDirection: "column", gap: 4 }}
    >
      <div style={{ ...sizeStyle("caption", "semibold"), color: palette.ink }}>
        {folderTranscriptionSummary(plan)}
      </div>
      <div style={muted}>{folderTranscriptionStateLine(plan)}</div>
      {failed ? (
        <div role="status" style={{ ...sizeStyle("caption"), color: palette.warning }}>
          {uiText("chat.transcription.failed")}
        </div>
      ) : null}
      {confirming ? (
        <div
          role="alertdialog"
          aria-label={uiText("chat.transcription.confirmTitle")}
          style={{ display: "flex", flexDirection: "column", gap: 6 }}
        >
          <span style={muted}>{folderTranscriptionConfirmMessage(plan)}</span>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button mode={mode} variant="ghost" onClick={() => setConfirming(false)} size="compact">
              {uiText("chat.common.cancel")}
            </Button>
            <Button
              mode={mode}
              variant="primary"
              onClick={() => void setEnabled(true)}
              size="compact"
            >
              {uiText("chat.transcription.transcribe")}
            </Button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          {plan.enabled ? (
            <Button
              mode={mode}
              variant="secondary"
              disabled={busy}
              onClick={() => void setEnabled(false)}
              size="compact"
            >
              {uiText("chat.transcription.stop")}
            </Button>
          ) : plan.available && plan.files > 0 ? (
            <Button
              mode={mode}
              variant="secondary"
              disabled={busy}
              onClick={() => setConfirming(true)}
              size="compact"
            >
              {uiText("chat.transcription.makeSearchable")}
            </Button>
          ) : null}
        </div>
      )}
    </div>
  );
}
