/**
 * OS-sandbox readiness under Shell & Security › This project › Shell Commands. The
 * runtime measures it (`getOsSandboxStatus`): a missing or non-functional
 * helper is shown with the runtime's reason and fix, never inferred from the
 * requested mode. "Recheck" re-probes after the user installed bubblewrap;
 * on Windows "Set Up Sandbox" runs the one-time setup (`setupOsSandbox`,
 * one administrator prompt), and a ready sandbox whose install keeps local
 * servers out of reach offers the same setup as "Allow local servers".
 */

import { useCallback, useEffect, useState, type JSX } from "react";
import { SettingsButton } from "./settings-controls.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  type ThemeMode,
  iconSizes,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";
import type { OsSandboxStatusView } from "../../domain/settings-extras.js";
import { uiText } from "../../i18n/ui-text.js";

export interface OsSandboxStatusActions {
  load: (recheck?: boolean) => Promise<OsSandboxStatusView | null>;
  setUp: () => Promise<{ status: OsSandboxStatusView | null; cancelled: boolean; error?: string }>;
}

const HELPER_LABEL: Record<NonNullable<OsSandboxStatusView["helper"]>, string> = {
  "sandbox-exec": "macOS Seatbelt",
  bwrap: "bubblewrap",
  "srt-win": uiText("settings.sandbox.windows")
};

export function OsSandboxStatusRow({
  mode,
  actions
}: {
  mode: ThemeMode;
  actions: OsSandboxStatusActions;
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const [status, setStatus] = useState<OsSandboxStatusView | null>(null);
  const [busy, setBusy] = useState<"recheck" | "setup" | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(
    async (recheck?: boolean): Promise<void> => {
      const next = await actions.load(recheck).catch(() => null);
      if (next) setStatus(next);
    },
    [actions]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const recheck = async (): Promise<void> => {
    setBusy("recheck");
    setNote(null);
    await load(true);
    setBusy(null);
  };

  const setUp = async (): Promise<void> => {
    setBusy("setup");
    setNote(null);
    const outcome = await actions
      .setUp()
      .catch((error: unknown) => ({ status: null, cancelled: false, error: String(error) }));
    if (outcome.status) setStatus(outcome.status);
    setNote(
      outcome.error
        ? uiText("settings.sandbox.setupFailed", { error: outcome.error })
        : outcome.cancelled
          ? uiText("settings.sandbox.cancelled")
          : null
    );
    setBusy(null);
  };

  if (!status || status.mode === "off") return null;
  const helper = status.helper ? HELPER_LABEL[status.helper] : uiText("settings.sandbox.os");

  return (
    <div
      role={status.ready ? "status" : "alert"}
      data-testid="os-sandbox-status"
      style={{ display: "flex", flexDirection: "column", gap: 6 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <span
          style={{ display: "inline-flex", color: status.ready ? palette.success : palette.danger }}
        >
          <PhosphorGlyph id={status.ready ? "check-circle" : "warning"} size={iconSizes.title} />
        </span>
        <span style={{ ...roleStyle("body", "inherit"), color: palette.ink }}>
          {status.ready
            ? uiText("settings.sandbox.active", { helper })
            : status.required
              ? uiText("settings.sandbox.requiredNotReady", { helper })
              : uiText("settings.sandbox.notReady", { helper })}
        </span>
        <span style={{ flex: 1 }} />
        {status.ready && status.loopbackClosed && status.canSetUp ? (
          <SettingsButton mode={mode} disabled={busy !== null} onClick={() => void setUp()}>
            {busy === "setup"
              ? uiText("settings.sandbox.settingUp")
              : uiText("settings.sandbox.allowLocalServers")}
          </SettingsButton>
        ) : null}
        {status.ready ? null : (
          <>
            {status.canSetUp ? (
              <SettingsButton mode={mode} disabled={busy !== null} onClick={() => void setUp()}>
                {busy === "setup"
                  ? uiText("settings.sandbox.settingUp")
                  : uiText("settings.sandbox.setUp")}
              </SettingsButton>
            ) : null}
            <SettingsButton mode={mode} disabled={busy !== null} onClick={() => void recheck()}>
              {busy === "recheck"
                ? uiText("settings.sandbox.checking")
                : uiText("settings.sandbox.recheck")}
            </SettingsButton>
          </>
        )}
      </div>
      {!status.ready && status.reason ? (
        <span
          style={{
            ...sizeStyle("bodySmall"),
            color: palette.inkSecondary,
            overflowWrap: "anywhere"
          }}
        >
          {status.reason}
        </span>
      ) : null}
      {/* The remediation names the button beside it; it is shown only where no button offers the fix. */}
      {!status.ready && status.remediation && !status.canSetUp ? (
        <span
          data-selectable=""
          style={{
            ...sizeStyle("bodySmall"),
            color: palette.inkSecondary,
            overflowWrap: "anywhere"
          }}
        >
          {status.remediation}
        </span>
      ) : null}
      {status.ready && status.loopbackClosed && status.canSetUp ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkSecondary }}>
          {uiText("settings.sandbox.loopbackClosed")}
        </span>
      ) : null}
      {note ? (
        <span style={{ ...sizeStyle("bodySmall"), color: palette.inkMuted }}>{note}</span>
      ) : null}
    </div>
  );
}
