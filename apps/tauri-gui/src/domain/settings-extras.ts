/**
 * Tolerant readers for the Language Servers, DocSync, OS-sandbox and
 * skill-hook approval settings IPC results. Wire shapes are owned by the
 * runtime (`lsp/catalog.ts`, `ipc/protocol.ts`
 * `getDocSyncStatus` / `OsSandboxStatus`, `skills/skill-hook-consent.ts`
 * `SkillHookApproval`);
 * this client validates and never re-derives. Malformed rows are dropped.
 */
import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";
import { formatLocale } from "./ui-locale.js";

export type LspServerSource = "project" | "managed" | "path";

export interface LspServerView {
  id: string;
  label: string;
  fileTypes: string[];
  installed: boolean;
  source?: LspServerSource;
  relevantForWorkspace: boolean;
  linterOnly: boolean;
  installMethod: string;
  manualCommand?: string;
  docsUrl?: string;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function isLspSource(value: unknown): value is LspServerSource {
  return value === "project" || value === "managed" || value === "path";
}

function readLspServer(value: unknown): LspServerView | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.label !== "string") return null;
  return {
    id: value.id,
    label: value.label,
    fileTypes: stringList(value.fileTypes),
    installed: value.installed === true,
    ...(isLspSource(value.source) ? { source: value.source } : {}),
    relevantForWorkspace: value.relevantForWorkspace === true,
    linterOnly: value.linterOnly === true,
    installMethod: typeof value.installMethod === "string" ? value.installMethod : "manual",
    ...(typeof value.manualCommand === "string" ? { manualCommand: value.manualCommand } : {}),
    ...(typeof value.docsUrl === "string" ? { docsUrl: value.docsUrl } : {})
  };
}

export function readLspServers(value: unknown): LspServerView[] {
  if (!isRecord(value) || !Array.isArray(value.servers)) return [];
  const servers: LspServerView[] = [];
  for (const entry of value.servers) {
    const parsed = readLspServer(entry);
    if (parsed) servers.push(parsed);
  }
  return servers;
}

/** One approved skill package (`listSkillHookTrust` → `SkillHookApproval`). */
export interface SkillHookApprovalView {
  skillId: string;
  /** `sha256:<hex>` of the approved package version. */
  trustHash: string;
  /** Package path recorded with the snapshot; absent before a snapshot exists. */
  sourceDir?: string;
}

export function readSkillHookApprovals(value: unknown): SkillHookApprovalView[] {
  if (!Array.isArray(value)) return [];
  const approvals: SkillHookApprovalView[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.skillId !== "string" || !entry.skillId) continue;
    approvals.push({
      skillId: entry.skillId,
      trustHash: typeof entry.trustHash === "string" ? entry.trustHash : "",
      ...(typeof entry.sourceDir === "string" && entry.sourceDir
        ? { sourceDir: entry.sourceDir }
        : {})
    });
  }
  return approvals;
}

/** Display form of a trust hash: algorithm prefix dropped, first 12 hex digits. */
export function shortSkillHookHash(trustHash: string): string {
  const hex = trustHash.startsWith("sha256:") ? trustHash.slice("sha256:".length) : trustHash;
  return hex.slice(0, 12);
}

export const DOCSYNC_STATES = [
  "idle",
  "detecting",
  "syncing",
  "searching",
  "ready",
  "error"
] as const;
export type DocSyncState = (typeof DOCSYNC_STATES)[number];

export interface DocSyncLibraryView {
  tech: string;
  version: string;
  /** Doc pages fetched; only present on synced rows. */
  pages?: number;
}

/** `getDocSyncStatus` — libraries detected in the workspace and the docs fetched for them. */
export interface DocSyncStatusView {
  enabled: boolean;
  state: DocSyncState;
  detected: DocSyncLibraryView[];
  synced: DocSyncLibraryView[];
  errorMessage: string | null;
}

function readDocSyncLibraries(value: unknown): DocSyncLibraryView[] {
  if (!Array.isArray(value)) return [];
  const libraries: DocSyncLibraryView[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.tech !== "string" || !entry.tech) continue;
    libraries.push({
      tech: entry.tech,
      version: typeof entry.version === "string" ? entry.version : "",
      ...(typeof entry.pages === "number" ? { pages: entry.pages } : {})
    });
  }
  return libraries;
}

export function readDocSyncStatus(value: unknown): DocSyncStatusView | null {
  if (!isRecord(value)) return null;
  const state = DOCSYNC_STATES.find((candidate) => candidate === value.state) ?? "idle";
  return {
    enabled: value.enabled === true,
    state,
    detected: readDocSyncLibraries(value.detected),
    synced: readDocSyncLibraries(value.synced),
    errorMessage:
      typeof value.errorMessage === "string" && value.errorMessage ? value.errorMessage : null
  };
}

/** Swift `DocSyncStatus.isBusy`: detection and fetching run in the background. */
export function docSyncIsBusy(status: DocSyncStatusView): boolean {
  return status.state === "detecting" || status.state === "syncing";
}

/** Pages fetched for a detected library (matched by tech), if it was synced. */
export function docSyncPagesFor(
  library: DocSyncLibraryView,
  status: DocSyncStatusView
): number | undefined {
  return status.synced.find((synced) => synced.tech === library.tech)?.pages;
}

/** `getOsSandboxStatus` — measured readiness of the OS sandbox around local execution. */
export interface OsSandboxStatusView {
  platform: string;
  helper: "sandbox-exec" | "bwrap" | "srt-win" | null;
  mode: "off" | "prefer" | "require";
  required: boolean;
  ready: boolean;
  reason: string | null;
  remediation: string | null;
  canSetUp: boolean;
  /** Ready, but the install keeps local servers out of reach; the same setup opens them. */
  loopbackClosed: boolean;
}

const OS_SANDBOX_HELPERS = ["sandbox-exec", "bwrap", "srt-win"] as const;
const OS_SANDBOX_MODES = ["off", "prefer", "require"] as const;

export function readOsSandboxStatus(value: unknown): OsSandboxStatusView | null {
  if (!isRecord(value) || typeof value.ready !== "boolean") return null;
  const helper = OS_SANDBOX_HELPERS.find((candidate) => candidate === value.helper) ?? null;
  const mode = OS_SANDBOX_MODES.find((candidate) => candidate === value.mode) ?? "prefer";
  return {
    platform: typeof value.platform === "string" ? value.platform : "",
    helper,
    mode,
    required: value.required === true,
    ready: value.ready,
    reason: typeof value.reason === "string" && value.reason ? value.reason : null,
    remediation:
      typeof value.remediation === "string" && value.remediation ? value.remediation : null,
    canSetUp: value.canSetUp === true,
    loopbackClosed: value.loopbackClosed === true
  };
}

/** `getOfficeRenderingPack` — the optional LibreOffice pack, with the sizes shown before the user agrees. */
export interface OfficePackStatusView {
  supported: boolean;
  installed: boolean;
  version: string;
  downloadBytes: number;
  diskBytes: number;
  installing: boolean;
  /** Path of a LibreOffice outside the pack that rendering uses. */
  systemSoffice: string | null;
  received: number | null;
  total: number | null;
  error: string | null;
}

export function readOfficePackStatus(value: unknown): OfficePackStatusView | null {
  if (!isRecord(value) || typeof value.installed !== "boolean") return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    supported: value.supported === true,
    installed: value.installed,
    version: typeof value.version === "string" ? value.version : "",
    downloadBytes: num(value.downloadBytes) ?? 0,
    diskBytes: num(value.diskBytes) ?? 0,
    installing: value.installing === true,
    systemSoffice:
      typeof value.systemSoffice === "string" && value.systemSoffice ? value.systemSoffice : null,
    received: num(value.received),
    total: num(value.total),
    error: typeof value.error === "string" && value.error ? value.error : null
  };
}

function megabytes(bytes: number): string {
  return `${Math.round(bytes / 1_000_000).toLocaleString(formatLocale)} MB`;
}

/** "Download 299 MB · needs about 843 MB on disk" */
export function officePackCostLine(status: OfficePackStatusView): string {
  return uiText("app.domain.officePack.cost", {
    download: megabytes(status.downloadBytes),
    disk: megabytes(status.diskBytes)
  });
}

export function officePackStateLine(status: OfficePackStatusView): string {
  if (status.installing) {
    const total = Math.max(status.total ?? status.downloadBytes, 1);
    return uiText("app.domain.officePack.downloading", {
      percent: Math.round(((status.received ?? 0) / total) * 100),
      total: megabytes(total)
    });
  }
  if (status.installed)
    return uiText("app.domain.officePack.installed", { version: status.version });
  if (status.systemSoffice) return uiText("app.domain.officePack.system");
  if (!status.supported) return uiText("app.domain.officePack.unsupported");
  if (status.error) return uiText("app.domain.officePack.failed", { error: status.error });
  return uiText("app.domain.officePack.notInstalled");
}
