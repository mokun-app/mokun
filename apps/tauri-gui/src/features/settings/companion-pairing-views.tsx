/**
 * Pairing rows of the Companion app pane — Swift `companionCopyRow`,
 * `companionPairingSection`, `companionDevicesView` and
 * `companionConnectionsView` (`SettingsView+Companion.swift`). Display only:
 * values arrive from the native companion owner; the code, the devices and
 * their revocation are the runtime's, reached through the bridge.
 */

import { useEffect, useState, type JSX } from "react";
import { SettingsButton } from "./settings-controls.js";
import {
  fontStacks,
  paletteFor,
  type ThemeMode,
  radii,
  iconSizes,
  weights,
  lineHeights,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { SettingsRow } from "../../ui/primitives/SettingsPaneCard.js";
import type {
  CompanionAuditEvent,
  CompanionDevice,
  CompanionPairing
} from "../../infrastructure/tauri/companion-bridge.js";
import { uiText } from "../../i18n/ui-text.js";
import { formatLocale } from "../../domain/ui-locale.js";

/** Swift `companionCopyRow`: 90 px label · mono value (middle-truncated) · copy. */
export function CompanionCopyRow({
  mode,
  label,
  value,
  copyLabel,
  onCopy
}: {
  mode: ThemeMode;
  label: string;
  value: string;
  /** Accessible name of the copy button, e.g. "Copy token". */
  copyLabel: string;
  onCopy: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <SettingsRow mode={mode} title={label}>
      <span
        style={{
          fontFamily: fontStacks.mono,
          ...sizeStyle("caption"),
          color: palette.inkSecondary,
          maxWidth: 320,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {value}
      </span>
      <button
        type="button"
        className="cx-hover-row"
        aria-label={copyLabel}
        title={copyLabel}
        onClick={onCopy}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 32,
          height: 32,
          borderRadius: radii.row,
          color: palette.inkSecondary
        }}
      >
        <PhosphorGlyph id="copy" size={iconSizes.control} />
      </button>
    </SettingsRow>
  );
}

/** Seconds left of a one-time code, re-read every second. */
export function useSecondsLeft(expiresAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (expiresAt === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);
  return expiresAt === null ? 0 : Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

export function formatCountdown(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * Swift pairing QR: 132 pt, H correction, centered Mokun logo on a 92 %
 * white rounded pad. Named difference: modules sit on an opaque white plate
 * (Swift draws them on a transparent background, which is unscannable on the
 * dark card). The code works once and expires; "New Code" mints another.
 */
export function CompanionPairingQrView({
  mode,
  pairing,
  busy,
  onNewCode,
  onCopyLink
}: {
  mode: ThemeMode;
  pairing: CompanionPairing | null;
  busy: boolean;
  onNewCode: () => void;
  onCopyLink: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  const remaining = useSecondsLeft(pairing?.expiresAt ?? null);
  const qr = remaining > 0 ? (pairing?.qr ?? null) : null;
  const quiet = 2;
  const extent = qr ? qr.size + quiet * 2 : 0;
  const logo = qr ? qr.size * 0.22 : 0;
  const pad = logo * 1.28;
  const center = qr ? qr.size / 2 : 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 16, paddingTop: 4 }}>
      {qr ? (
        <svg
          role="img"
          aria-label={uiText("settings.companion.qrLabel")}
          width={132}
          height={132}
          viewBox={`${-quiet} ${-quiet} ${extent} ${extent}`}
          shapeRendering="crispEdges"
          style={{ flexShrink: 0, borderRadius: radii.row, background: "#FFFFFF" }}
        >
          <path d={qr.path} fill="rgb(31,26,23)" />
          <rect
            x={center - pad / 2}
            y={center - pad / 2}
            width={pad}
            height={pad}
            rx={pad * 0.18}
            fill="rgba(255,255,255,0.92)"
            shapeRendering="geometricPrecision"
          />
          <image
            href="/mokun-logo.png"
            x={center - logo / 2}
            y={center - logo / 2}
            width={logo}
            height={logo}
          />
        </svg>
      ) : null}
      <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0 }}>
        <span style={{ ...sizeStyle("body", "medium"), color: palette.ink }}>
          {uiText("settings.companion.qrScan")}
        </span>
        <span
          role="status"
          style={{
            maxWidth: 260,
            ...sizeStyle("bodySmall"),
            lineHeight: lineHeights.sectionTitle,
            color: palette.inkSecondary
          }}
        >
          {qr
            ? uiText("settings.companion.codeExpiresIn", { time: formatCountdown(remaining) })
            : uiText("settings.companion.codeExpired")}
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <SettingsButton mode={mode} disabled={busy} onClick={onNewCode}>
            {uiText("settings.companion.newCode")}
          </SettingsButton>
          {qr ? (
            <button
              type="button"
              className="cx-hover-row"
              aria-label={uiText("settings.companion.copyLink")}
              title={uiText("settings.companion.copyLink")}
              onClick={onCopyLink}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 32,
                height: 32,
                borderRadius: radii.row,
                color: palette.inkSecondary
              }}
            >
              <PhosphorGlyph id="copy" size={iconSizes.control} />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Swift `companionDevicesView`: paired phones, each revocable on its own. */
export function CompanionDevicesList({
  mode,
  devices,
  busy,
  onRevoke
}: {
  mode: ThemeMode;
  devices: CompanionDevice[];
  busy: boolean;
  onRevoke: (id: string) => void;
}): JSX.Element {
  if (devices.length === 0) {
    return <SettingsRow mode={mode} title={uiText("settings.companion.devices.none")} />;
  }
  return (
    <>
      {devices.map((device) => (
        <SettingsRow
          key={device.id}
          mode={mode}
          title={device.name}
          detail={
            device.lastSeenAt === null
              ? uiText("settings.companion.devices.neverConnected")
              : uiText("settings.companion.devices.lastSeen", {
                  when: new Date(device.lastSeenAt).toLocaleString(formatLocale, {
                    dateStyle: "medium",
                    timeStyle: "short"
                  })
                })
          }
        >
          <SettingsButton mode={mode} disabled={busy} onClick={() => onRevoke(device.id)}>
            {uiText("settings.companion.devices.revoke")}
          </SettingsButton>
        </SettingsRow>
      ))}
    </>
  );
}

function auditGlyph(kind: string): string {
  switch (kind) {
    case "ws_connect":
      return "device-mobile";
    case "ws_disconnect":
      return "x-circle";
    case "lockout":
      return "lock";
    case "approval":
      return "check-circle";
    default:
      return "warning";
  }
}

export function auditLabel(kind: string): string {
  switch (kind) {
    case "ws_connect":
      return uiText("settings.companion.audit.connected");
    case "ws_disconnect":
      return uiText("settings.companion.audit.disconnected");
    case "approval":
      return uiText("settings.companion.audit.approved");
    case "lockout":
      return uiText("settings.companion.audit.lockedOut");
    default:
      return uiText("settings.companion.audit.authFailed");
  }
}

const isFailure = (kind: string): boolean => kind === "auth_fail" || kind === "lockout";

/** Swift `companionConnectionsView`: collapsed disclosure of the audit tail. */
export function CompanionRecentConnections({
  mode,
  events
}: {
  mode: ThemeMode;
  events: CompanionAuditEvent[];
}): JSX.Element | null {
  const palette = paletteFor(mode);
  const [open, setOpen] = useState(false);
  if (events.length === 0) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <button
        type="button"
        className="cx-settings-link"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        style={{
          display: "inline-flex",
          alignSelf: "flex-start",
          alignItems: "center",
          gap: 6,
          ...sizeStyle("bodySmall"),
          color: palette.inkSecondary
        }}
      >
        <PhosphorGlyph id={open ? "caret-down" : "caret-right"} size={iconSizes.tiny} />
        {uiText("settings.companion.recent")}
      </button>
      {open ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 4, ...sizeStyle("caption") }}>
          {events.map((event) => (
            <div
              key={`${event.at}-${event.kind}-${event.remote}`}
              style={{ display: "flex", alignItems: "center", gap: 8 }}
            >
              <span
                style={{
                  width: 14,
                  display: "inline-flex",
                  justifyContent: "center",
                  color: isFailure(event.kind) ? palette.danger : palette.inkSecondary
                }}
              >
                <PhosphorGlyph id={auditGlyph(event.kind)} size={iconSizes.tiny} />
              </span>
              <span style={{ color: palette.inkSecondary }}>
                {new Date(event.at).toLocaleString(formatLocale, {
                  dateStyle: "medium",
                  timeStyle: "short"
                })}
              </span>
              <span style={{ color: palette.ink }}>{auditLabel(event.kind)}</span>
              {event.device ? (
                <span style={{ color: palette.ink, fontWeight: weights.medium }}>
                  {event.device}
                </span>
              ) : null}
              <span style={{ fontFamily: fontStacks.mono, color: palette.inkSecondary }}>
                {event.remote}
              </span>
              {event.detail ? (
                <span style={{ color: palette.inkSecondary }}>{event.detail}</span>
              ) : null}
            </div>
          ))}
          <span style={{ paddingTop: 4, ...sizeStyle("badge"), color: palette.inkSecondary }}>
            {uiText("settings.companion.recentDetail")}
          </span>
        </div>
      ) : null}
    </div>
  );
}
