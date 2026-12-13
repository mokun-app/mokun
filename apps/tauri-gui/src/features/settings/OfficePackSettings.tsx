/**
 * Settings › Chats & Attachments › Office rendering — the optional LibreOffice
 * pack (Swift `OfficePackSettingsSection`). The download starts only after the
 * user saw both sizes and confirmed; progress is polled while it runs.
 */

import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { SettingsButton, SettingsRow } from "./settings-controls.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import {
  officePackCostLine,
  officePackStateLine,
  type OfficePackStatusView
} from "../../domain/settings-extras.js";
import { uiText } from "../../i18n/ui-text.js";

export interface OfficePackActions {
  load: () => Promise<OfficePackStatusView | null>;
  install: () => Promise<OfficePackStatusView | null>;
  remove: () => Promise<OfficePackStatusView | null>;
}

const POLL_MS = 1000;

export function OfficePackSettings({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: OfficePackActions;
}): JSX.Element {
  const palette = paletteFor(mode);
  const [status, setStatus] = useState<OfficePackStatusView | null>(null);
  const [confirming, setConfirming] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const next = await actions.load().catch(() => null);
    if (next) setStatus(next);
    if (next?.installing) timer.current = setTimeout(() => void refresh(), POLL_MS);
  }, [actions]);

  useEffect(() => {
    void refresh();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [refresh]);

  const install = async (): Promise<void> => {
    setConfirming(false);
    const next = await actions.install().catch(() => null);
    if (next) setStatus(next);
    timer.current = setTimeout(() => void refresh(), POLL_MS);
  };

  const remove = async (): Promise<void> => {
    const next = await actions.remove().catch(() => null);
    if (next) setStatus(next);
  };

  if (!status)
    return (
      <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>
        {uiText("settings.officePack.checking")}
      </span>
    );
  const usesSystem = !status.installed && status.systemSoffice !== null;
  const action =
    status.installing || !status.supported || usesSystem || confirming ? null : status.installed ? (
      <SettingsButton mode={mode} style={{ color: palette.danger }} onClick={() => void remove()}>
        {uiText("settings.common.remove")}
      </SettingsButton>
    ) : (
      <SettingsButton mode={mode} onClick={() => setConfirming(true)}>
        {uiText("settings.officePack.install")}
      </SettingsButton>
    );
  return (
    <div data-testid="office-pack" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <SettingsRow
        mode={mode}
        title={officePackStateLine(status)}
        detail={
          usesSystem
            ? (status.systemSoffice ?? undefined)
            : status.supported && !status.installing
              ? officePackCostLine(status)
              : undefined
        }
      >
        {action}
      </SettingsRow>
      {status.installing ? (
        <progress
          value={status.received ?? 0}
          max={Math.max(status.total ?? status.downloadBytes, 1)}
          style={{ width: "100%" }}
        />
      ) : status.supported && confirming ? (
        <div
          role="alertdialog"
          aria-label={uiText("settings.officePack.confirmLabel")}
          style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}
        >
          <span
            style={{ flex: 1, minWidth: 0, ...sizeStyle("bodySmall"), color: palette.inkSecondary }}
          >
            {uiText("settings.officePack.confirmText", {
              version: status.version,
              cost: officePackCostLine(status)
            })}
          </span>
          <div style={{ display: "flex", gap: 8 }}>
            <SettingsButton mode={mode} onClick={() => setConfirming(false)}>
              {uiText("settings.common.cancel")}
            </SettingsButton>
            <SettingsButton mode={mode} variant="primary" onClick={() => void install()}>
              {uiText("settings.officePack.download")}
            </SettingsButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
