/**
 * Companion app pane — Swift `companionSection` (`SettingsView+Companion.swift`).
 * The listener is the runtime's own `gui run --companion` process (pinned TLS,
 * per-device tokens, one-time pairing codes, per-address lockout); the native
 * shell starts/stops it and relays the pairing offer, the device list and
 * revocation (`src-tauri/src/companion.rs`). Pairing is an expiring QR /
 * link, no Bonjour discovery.
 *
 * Named difference from Swift: an explicit "Allow connections from other
 * devices" opt-in. The runtime binds loopback unless `MOKUN_COMPANION_BIND`
 * opts in (hardening 7d); this pane surfaces that opt-in instead of showing
 * LAN URLs for a listener a phone cannot reach.
 */

import { useCallback, useEffect, useRef, useState, type JSX } from "react";
import { SettingsPaneCard } from "../../ui/primitives/SettingsPaneCard.js";
import { paletteFor, type ThemeMode, radii, sizeStyle } from "../../ui/theme/tokens.js";
import { platformCopy, type DesktopPlatform } from "../../domain/capabilities.js";
import type {
  CompanionBridge,
  CompanionStatus
} from "../../infrastructure/tauri/companion-bridge.js";
import {
  SettingsButton,
  SettingsNote,
  SettingsRow,
  SettingsToggleRow
} from "./settings-controls.js";
import {
  CompanionCopyRow,
  CompanionDevicesList,
  CompanionPairingQrView,
  CompanionRecentConnections
} from "./companion-pairing-views.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";
import { uiText } from "../../i18n/ui-text.js";
import { InlineError } from "../../ui/primitives/InlineError.js";
import { TextField } from "../../ui/primitives/TextField.js";

/** Swift polls nothing — its view re-renders on Observation. The native owner
 *  has no push channel, so the pane refreshes while it is visible. */
export const COMPANION_POLL_MS = 3000;

export interface CompanionSettingsProps {
  mode: ThemeMode;
  /** `null` outside the desktop shell (browser preview / tests). */
  bridge: CompanionBridge | null;
  platform: DesktopPlatform;
}

export function companionStatusText(status: CompanionStatus | null, pending: boolean): string {
  if (pending || status?.phase === "starting") return uiText("settings.companion.starting");
  if (status?.phase === "running") {
    return uiText("settings.companion.running", {
      port: String(status.listeningPort ?? status.port)
    });
  }
  return uiText("settings.companion.notRunning");
}

function platformFirewallNote(platform: DesktopPlatform, port: number): string | null {
  if (platform === "windows") {
    return uiText("settings.companion.firewallWindows");
  }
  if (platform === "linux") {
    return uiText("settings.companion.firewallLinux", { port: String(port) });
  }
  return null;
}

function CompanionStatusRow({
  mode,
  status,
  starting,
  busy,
  onRevokeAll
}: {
  mode: ThemeMode;
  status: CompanionStatus | null;
  starting: boolean;
  busy: boolean;
  onRevokeAll: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const running = status?.phase === "running";
  return (
    <div role="status" style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 36 }}>
      <span
        aria-hidden="true"
        style={{
          width: 8,
          height: 8,
          borderRadius: radii.pill,
          flexShrink: 0,
          background: running ? palette.success : palette.danger
        }}
      />
      <span style={{ flex: 1, ...sizeStyle("body", "medium"), color: palette.ink }}>
        {companionStatusText(status, starting && !running)}
      </span>
      {running && status.devices.length > 0 ? (
        <SettingsButton
          mode={mode}
          disabled={busy}
          title={uiText("settings.companion.devices.revokeAllHint")}
          onClick={onRevokeAll}
        >
          {uiText("settings.companion.devices.revokeAll")}
        </SettingsButton>
      ) : null}
    </div>
  );
}

function CompanionErrorNote({
  mode,
  error
}: {
  mode: ThemeMode;
  error: string | null;
}): JSX.Element | null {
  if (!error) return null;
  return (
    <InlineError mode={mode} size="body">
      {error}
    </InlineError>
  );
}

function CompanionPortRow({
  mode,
  draft,
  disabled,
  onDraft,
  onCommit
}: {
  mode: ThemeMode;
  draft: string;
  disabled: boolean;
  onDraft: (value: string) => void;
  onCommit: () => void;
}): JSX.Element {
  return (
    <SettingsRow mode={mode} title={uiText("settings.companion.port")}>
      <TextField
        size="settings"
        mode={mode}
        aria-label={uiText("settings.companion.portLabel")}
        inputMode="numeric"
        value={draft}
        disabled={disabled}
        onChange={(event) => onDraft(event.target.value.replace(/[^0-9]/g, ""))}
        onBlur={onCommit}
        onKeyDown={(event) => {
          if (event.key === "Enter") onCommit();
        }}
        style={{ width: 96 }}
      />
    </SettingsRow>
  );
}

function CompanionFooterNotes({
  mode,
  firewallNote,
  allowNetwork
}: {
  mode: ThemeMode;
  firewallNote: string | null;
  allowNetwork: boolean;
}): JSX.Element {
  return (
    <>
      {firewallNote ? <SettingsNote mode={mode}>{firewallNote}</SettingsNote> : null}
      <SettingsNote mode={mode}>
        {allowNetwork
          ? uiText("settings.companion.networkNote")
          : uiText("settings.companion.localNote")}
      </SettingsNote>
    </>
  );
}

function CompanionPreview({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <SettingsPaneCard mode={mode} title={uiText("settings.companion.title")}>
      <SettingsToggleRow
        mode={mode}
        label={uiText("settings.companion.allow")}
        checked={false}
        disabled
        detail={uiText("settings.companion.desktopOnly")}
        onChange={() => undefined}
      />
      <SettingsNote mode={mode}>{uiText("settings.companion.previewNote")}</SettingsNote>
    </SettingsPaneCard>
  );
}

function CompanionAddresses({
  mode,
  status,
  loopbackOnly
}: {
  mode: ThemeMode;
  status: CompanionStatus;
  loopbackOnly: boolean;
}): JSX.Element {
  return (
    <>
      {status.endpoints.map((endpoint) => (
        <CompanionCopyRow
          key={endpoint.url}
          mode={mode}
          label={endpoint.label}
          value={endpoint.url}
          copyLabel={uiText("settings.companion.copyAddress", { label: endpoint.label })}
          onCopy={() => void navigator.clipboard?.writeText(endpoint.url)}
        />
      ))}
      {loopbackOnly ? (
        <SettingsNote mode={mode}>{uiText("settings.companion.loopbackNote")}</SettingsNote>
      ) : null}
      {!loopbackOnly && status.endpoints.length === 0 ? (
        <SettingsNote mode={mode}>{uiText("settings.companion.noAddress")}</SettingsNote>
      ) : null}
      <CompanionRecentConnections mode={mode} events={status.recent} />
    </>
  );
}

interface ReadOrder {
  /** Whether an answer requested now may still be shown when it arrives. */
  begin(): () => boolean;
  /** Drops every answer still on its way; returns the check for the request that does. */
  supersede(): () => boolean;
}

/** One count for all status answers, raised by every user action and every requested code:
 *  an answer asked for under an older count describes the listener before that change. */
function createReadOrder(): ReadOrder {
  let changes = 0;
  const begin = (): (() => boolean) => {
    const asked = changes;
    return () => changes === asked;
  };
  return {
    begin,
    supersede: () => {
      changes += 1;
      return begin();
    }
  };
}

export function CompanionSettings({ mode, bridge, platform }: CompanionSettingsProps): JSX.Element {
  const [status, setStatus] = useState<CompanionStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingEnabled, setPendingEnabled] = useState<boolean | null>(null);
  const [portDraft, setPortDraft] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [reads] = useState(createReadOrder);

  const apply = useCallback((next: CompanionStatus) => {
    setStatus(next);
    setPortDraft(String(next.port));
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    if (!bridge || busyRef.current) return;
    const isCurrent = reads.begin();
    try {
      const next = await bridge.status();
      if (!isCurrent()) return;
      setStatus(next);
      setPortDraft((draft) => (draft === "" ? String(next.port) : draft));
    } catch (error) {
      if (isCurrent()) setLocalError(unknownErrorMessage(error));
    }
  }, [bridge, reads]);

  useEffect(() => {
    void refresh();
    if (!bridge) return;
    const timer = setInterval(() => void refresh(), COMPANION_POLL_MS);
    return () => clearInterval(timer);
  }, [bridge, refresh]);

  const run = useCallback(
    async (work: () => Promise<CompanionStatus>): Promise<void> => {
      reads.supersede();
      busyRef.current = true;
      setBusy(true);
      setLocalError(null);
      try {
        apply(await work());
      } catch (error) {
        setLocalError(unknownErrorMessage(error));
      } finally {
        busyRef.current = false;
        setBusy(false);
        setPendingEnabled(null);
      }
    },
    [apply, reads]
  );

  // A fresh code on open, and again once a phone used the last one (Swift
  // `.task(id:)`); a loopback listener has no address a phone could reach.
  const pairAddress =
    status?.phase === "running" && status.allowNetwork ? (status.endpoints[0]?.url ?? "") : "";
  const deviceCount = status?.devices.length ?? 0;
  useEffect(() => {
    if (!bridge || !pairAddress) return;
    const isCurrent = reads.supersede();
    void bridge
      .newPairing()
      .then((next) => {
        if (isCurrent()) setStatus(next);
      })
      .catch((error: unknown) => {
        if (isCurrent()) setLocalError(unknownErrorMessage(error));
      });
    return () => void reads.supersede();
  }, [bridge, pairAddress, deviceCount, reads]);

  if (!bridge) {
    return <CompanionPreview mode={mode} />;
  }

  const enabled = pendingEnabled ?? status?.enabled ?? false;
  const running = status?.phase === "running";

  const starting = pendingEnabled === true || status?.phase === "starting";
  const loopbackOnly = running && status.bindHost === "127.0.0.1";
  const error = localError ?? status?.error ?? null;
  const firewallNote = status?.allowNetwork
    ? platformFirewallNote(platform, status.listeningPort ?? status.port)
    : null;

  const commitPort = (): void => {
    const port = Number(portDraft.trim());
    if (!status || port === status.port) return;
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      setLocalError(uiText("settings.companion.portRange"));
      return;
    }
    void run(() => bridge.setPort(port));
  };

  return (
    <>
      <SettingsPaneCard mode={mode} title={uiText("settings.companion.title")}>
        <SettingsToggleRow
          mode={mode}
          label={uiText("settings.companion.allow")}
          checked={enabled}
          disabled={busy || status === null}
          onChange={(next) => {
            setPendingEnabled(next);
            void run(() => bridge.setEnabled(next));
          }}
        />

        {enabled ? (
          <>
            <SettingsToggleRow
              mode={mode}
              label={uiText("settings.companion.network")}
              detail={uiText("settings.companion.networkDetail")}
              checked={status?.allowNetwork ?? false}
              disabled={busy}
              onChange={(next) => void run(() => bridge.setNetworkAccess(next))}
            />

            <SettingsToggleRow
              mode={mode}
              label={uiText("settings.companion.codeChats")}
              detail={uiText("settings.companion.codeChatsDetail", {
                device: platformCopy(platform).thisDevice
              })}
              checked={status?.allowCodeChats ?? true}
              disabled={busy || !running}
              onChange={(next) => void run(() => bridge.setAllowCodeChats(next))}
            />

            <CompanionStatusRow
              mode={mode}
              status={status}
              starting={starting}
              busy={busy}
              onRevokeAll={() => void run(() => bridge.revokeAll())}
            />

            {running ? (
              <CompanionAddresses mode={mode} status={status} loopbackOnly={loopbackOnly} />
            ) : !running ? (
              <CompanionPortRow
                mode={mode}
                draft={portDraft}
                disabled={busy || starting}
                onDraft={setPortDraft}
                onCommit={commitPort}
              />
            ) : null}

            <CompanionErrorNote mode={mode} error={error} />

            <CompanionFooterNotes
              mode={mode}
              firewallNote={firewallNote}
              allowNetwork={status?.allowNetwork ?? false}
            />
          </>
        ) : null}
      </SettingsPaneCard>
      {enabled && running && status.allowNetwork && pairAddress ? (
        <SettingsPaneCard mode={mode} title={uiText("settings.companion.pairTitle")}>
          <CompanionPairingQrView
            mode={mode}
            pairing={status.pairing}
            busy={busy}
            onNewCode={() => void run(() => bridge.newPairing())}
            onCopyLink={() =>
              void bridge.copyPairingLink().catch((copyError: unknown) => {
                setLocalError(unknownErrorMessage(copyError));
              })
            }
          />
        </SettingsPaneCard>
      ) : null}
      {enabled && running ? (
        <SettingsPaneCard
          mode={mode}
          title={uiText("settings.companion.devices.title")}
          subtitle={uiText("settings.companion.devices.detail")}
        >
          <CompanionDevicesList
            mode={mode}
            devices={status.devices}
            busy={busy}
            onRevoke={(id) => void run(() => bridge.revokeDevice(id))}
          />
        </SettingsPaneCard>
      ) : null}
    </>
  );
}
