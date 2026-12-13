/**
 * iOS companion bridge — thin wrappers over the native `companion_*`
 * commands (`src-tauri/src/companion.rs`). Rust owns the companion runtime
 * process, its bind scope, the admin credential and the pinned transport; the
 * renderer receives only display facts (endpoints, the QR matrix of the
 * current expiring code, the paired devices). The pairing link crosses once
 * per explicit copy and goes straight to the clipboard — it is never stored
 * in React state.
 */

import { invoke } from "@tauri-apps/api/core";
import { isTauriRuntime } from "./tauri-transport.js";
import { platformCopy } from "../../domain/capabilities.js";
import { isRecord } from "../../domain/is-record.js";
import { activeUiLocale, uiText } from "../../i18n/ui-text.js";
import { currentUiPlatform } from "../../ui/ui-platform.js";

export type CompanionPhase = "stopped" | "starting" | "running";

/** The shell names an address by kind (`companion.rs`); the person reads it in the UI language. */
function endpointLabel(shellLabel: string): string {
  if (shellLabel === "LAN") return uiText("settings.companion.endpointLan");
  if (shellLabel === "Network") return uiText("settings.companion.endpointNetwork");
  if (shellLabel !== "This computer") return shellLabel;
  const device = platformCopy(currentUiPlatform()).thisDevice;
  return device.charAt(0).toLocaleUpperCase(activeUiLocale) + device.slice(1);
}

export interface CompanionEndpoint {
  label: string;
  url: string;
}

export interface CompanionPairingQr {
  /** Modules per side. */
  size: number;
  /** SVG path of dark modules in module units. */
  path: string;
}

export interface CompanionPairing {
  qr: CompanionPairingQr;
  /** Epoch milliseconds; the one-time code stops working then. */
  expiresAt: number;
}

export interface CompanionDevice {
  id: string;
  name: string;
  /** Epoch milliseconds of the last authenticated request; null before the first. */
  lastSeenAt: number | null;
}

export interface CompanionAuditEvent {
  kind: string;
  remote: string;
  /** Epoch milliseconds. */
  at: number;
  detail?: string;
  /** The paired phone behind the event, when there is one. */
  device?: string;
}

export interface CompanionStatus {
  enabled: boolean;
  port: number;
  allowNetwork: boolean;
  phase: CompanionPhase;
  listeningPort: number | null;
  bindHost: string | null;
  endpoints: CompanionEndpoint[];
  pairing: CompanionPairing | null;
  devices: CompanionDevice[];
  /** A paired phone may open, continue and start code chats. */
  allowCodeChats: boolean;
  error: string | null;
  recent: CompanionAuditEvent[];
}

export interface CompanionBridge {
  /** Status plus the phones paired right now. */
  status(): Promise<CompanionStatus>;
  setEnabled(enabled: boolean): Promise<CompanionStatus>;
  setPort(port: number): Promise<CompanionStatus>;
  setNetworkAccess(allow: boolean): Promise<CompanionStatus>;
  setAllowCodeChats(allow: boolean): Promise<CompanionStatus>;
  /** A fresh one-time code replaces the shown one. */
  newPairing(): Promise<CompanionStatus>;
  revokeDevice(id: string): Promise<CompanionStatus>;
  revokeAll(): Promise<CompanionStatus>;
  /** Copies the current pairing link to the clipboard; never returns it. */
  copyPairingLink(): Promise<void>;
}

const str = (value: unknown): string | null => (typeof value === "string" ? value : null);
const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/** Validates the native payload; malformed fields degrade to "absent". */
export function readCompanionStatus(value: unknown): CompanionStatus {
  const record = isRecord(value) ? value : {};
  const phase = record.phase;
  const pairing = isRecord(record.pairing) ? record.pairing : null;
  const qr = isRecord(pairing?.qr) ? pairing.qr : null;
  const pairingSize = num(qr?.size);
  const pairingPath = str(qr?.path);
  const expiresAt = num(pairing?.expiresAt);
  return {
    enabled: record.enabled === true,
    port: num(record.port) ?? 8790,
    allowNetwork: record.allowNetwork === true,
    phase: phase === "starting" || phase === "running" ? phase : "stopped",
    listeningPort: num(record.listeningPort),
    bindHost: str(record.bindHost),
    endpoints: (Array.isArray(record.endpoints) ? record.endpoints : []).flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const label = str(entry.label);
      const url = str(entry.url);
      return label && url ? [{ label: endpointLabel(label), url }] : [];
    }),
    pairing:
      pairingSize && pairingPath && expiresAt !== null && /^[Mhvz0-9 -]*$/.test(pairingPath)
        ? { qr: { size: pairingSize, path: pairingPath }, expiresAt }
        : null,
    devices: (Array.isArray(record.devices) ? record.devices : []).flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const id = str(entry.id);
      const name = str(entry.name);
      return id && name ? [{ id, name, lastSeenAt: num(entry.lastSeenAt) }] : [];
    }),
    allowCodeChats: record.allowCodeChats !== false,
    error: str(record.error),
    recent: (Array.isArray(record.recent) ? record.recent : []).flatMap((entry) => {
      if (!isRecord(entry)) return [];
      const kind = str(entry.kind);
      const remote = str(entry.remote);
      const at = num(entry.at);
      if (!kind || remote === null || at === null) return [];
      const detail = str(entry.detail);
      const device = str(entry.device);
      return [{ kind, remote, at, ...(detail ? { detail } : {}), ...(device ? { device } : {}) }];
    })
  };
}

export function companionBridgeAvailable(): boolean {
  return isTauriRuntime();
}

export function createCompanionBridge(): CompanionBridge {
  const call = async (command: string, args?: Record<string, unknown>) =>
    readCompanionStatus(await invoke<unknown>(command, args));
  return {
    status: () => call("companion_status"),
    setEnabled: (enabled) => call("companion_set_enabled", { enabled }),
    setPort: (port) => call("companion_set_port", { port }),
    setNetworkAccess: (allow) => call("companion_set_network_access", { allow }),
    setAllowCodeChats: (allow) => call("companion_set_allow_code_chats", { allow }),
    newPairing: () => call("companion_new_pairing"),
    revokeDevice: (id) => call("companion_revoke_device", { id }),
    revokeAll: () => call("companion_revoke_all"),
    copyPairingLink: async () => {
      const link = await invoke<string>("companion_pairing_link");
      await navigator.clipboard.writeText(link);
    }
  };
}
