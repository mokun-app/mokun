/**
 * The Sandbox row of Shell & security: the mode, what it means on this computer right now, and — where
 * the computer cannot sandbox yet — the runtime's reason with the fix. "Recheck" measures again after the
 * user changed the machine; on Windows "Set up sandbox" runs the one-time setup (one administrator
 * prompt), which also opens local servers to a sandbox installed without them.
 */

import { useCallback, useEffect, useState, type JSX } from "react";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import type { OsSandboxStatusView } from "../../domain/settings-extras.js";
import {
  sandboxInfo,
  sandboxStatusLine,
  type SandboxMode,
  type SandboxStatusLine,
  type ShellSettings
} from "../../domain/shell-security.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { PopupMenuButton } from "../../ui/primitives/PopupMenuButton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { SettingsMarkedRow } from "./SettingsMarkedRow.js";
import { SettingsButton, SettingsNote } from "./settings-controls.js";
import type { OsSandboxStatusActions } from "./shell-security-port.js";

export interface SandboxMachine {
  status: OsSandboxStatusView | null;
  busy: "recheck" | "setup" | null;
  /** How the last setup ended, where it did not work. */
  note: string | null;
  recheck: () => Promise<void>;
  setUp: () => Promise<void>;
}

export function useSandboxMachine(actions: OsSandboxStatusActions): SandboxMachine {
  const [status, setStatus] = useState<OsSandboxStatusView | null>(null);
  const [busy, setBusy] = useState<SandboxMachine["busy"]>(null);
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
  const recheck = useCallback(async (): Promise<void> => {
    setBusy("recheck");
    setNote(null);
    await load(true);
    setBusy(null);
  }, [load]);
  const setUp = useCallback(async (): Promise<void> => {
    setBusy("setup");
    setNote(null);
    const outcome = await actions.setUp().catch((error: unknown) => ({
      status: null,
      cancelled: false,
      error: unknownErrorMessage(error)
    }));
    if (outcome.status) setStatus(outcome.status);
    if (outcome.error) setNote(uiText("settings.sandbox.setupFailed", { error: outcome.error }));
    else if (outcome.cancelled) setNote(uiText("settings.sandbox.cancelled"));
    setBusy(null);
  }, [actions]);
  return { status, busy, note, recheck, setUp };
}

/** What stands between this computer and a working sandbox; nothing where it works. */
function MachineHelp({
  mode,
  machine
}: {
  mode: ThemeMode;
  machine: SandboxMachine;
}): JSX.Element | null {
  const { status, busy, note } = machine;
  if (!status) return null;
  const serversClosed = status.ready && status.loopbackClosed && status.canSetUp;
  if (status.ready && !serversClosed) return null;
  // The fix is text only where no button offers it.
  const texts = status.ready
    ? [uiText("settings.sandbox.loopbackClosed")]
    : [status.reason, status.canSetUp ? null : status.remediation];
  const setupLabel = serversClosed
    ? uiText("settings.sandbox.allowLocalServers")
    : uiText("settings.sandbox.setUp");
  return (
    <div role="status" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {[...texts, note].map((text) =>
        text ? (
          <SettingsNote key={text} mode={mode}>
            {text}
          </SettingsNote>
        ) : null
      )}
      <div style={{ display: "flex", gap: 8 }}>
        {status.canSetUp ? (
          <SettingsButton mode={mode} disabled={busy !== null} onClick={() => void machine.setUp()}>
            {busy === "setup" ? uiText("settings.sandbox.settingUp") : setupLabel}
          </SettingsButton>
        ) : null}
        {status.ready ? null : (
          <SettingsButton
            mode={mode}
            disabled={busy !== null}
            onClick={() => void machine.recheck()}
          >
            {busy === "recheck"
              ? uiText("settings.sandbox.checking")
              : uiText("settings.sandbox.recheck")}
          </SettingsButton>
        )}
      </div>
    </div>
  );
}

const MODES: ReadonlyArray<{ value: SandboxMode; label: string }> = [
  { value: "prefer", label: uiText("shellSecurity.sandbox.prefer") },
  { value: "require", label: uiText("shellSecurity.sandbox.require") },
  { value: "off", label: uiText("shellSecurity.sandbox.off") }
];

export interface SandboxRowProps {
  mode: ThemeMode;
  platform: DesktopPlatform;
  settings: ShellSettings;
  machine: SandboxMachine;
  /** The app runs commands only inside the sandbox, whatever is stored. */
  enforced: boolean;
  /** The page shows the app's value and does not change it. */
  locked: boolean;
  isOwn: boolean;
  onFollowApp: () => void;
  onChange: (mode: SandboxMode) => void;
}

export function SandboxRow({
  mode,
  platform,
  settings,
  machine,
  enforced,
  locked,
  isOwn,
  onFollowApp,
  onChange
}: SandboxRowProps): JSX.Element {
  const measured = sandboxStatusLine(settings, machine.status);
  const lock: SandboxStatusLine = {
    text: uiText("shellSecurity.sandbox.enforced"),
    tone: "neutral"
  };
  // A sandbox that does not work matters more than the reason for the lock.
  const status = enforced && measured?.tone !== "warning" ? lock : measured;
  const title = uiText("shellSecurity.sandbox.title");
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
      <SettingsMarkedRow
        mode={mode}
        title={title}
        info={sandboxInfo(platform)}
        status={status}
        isOwn={isOwn && !enforced}
        onFollowApp={onFollowApp}
        disabled={locked || enforced}
      >
        <PopupMenuButton
          mode={mode}
          variant="bezel"
          align="end"
          ariaLabel={title}
          value={settings.shellOsSandboxMode}
          options={MODES}
          disabled={locked || enforced}
          onSelect={onChange}
        />
      </SettingsMarkedRow>
      {settings.shellOsSandboxMode === "off" ? null : <MachineHelp mode={mode} machine={machine} />}
    </div>
  );
}
