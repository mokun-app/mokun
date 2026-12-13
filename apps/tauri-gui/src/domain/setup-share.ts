/**
 * Wire readers for "Share my setup" bundles and Claude plugins installed
 * from a GitHub URL. The runtime owns every decision (secret findings,
 * preview status, warnings — `backup/setup-bundle-*.ts`,
 * `skills/registry/claude-plugin-installer.ts`); these only shape the JSON.
 */

import { isRecord } from "./is-record.js";
import { uiText } from "../i18n/ui-text.js";

export interface SetupCandidates {
  skills: Array<{ id: string; name: string; description?: string }>;
  commands: string[];
  agents: string[];
  mcpServers: Array<{ name: string; detail?: string }>;
  hookCommandCount: number;
}

export interface SetupSelection {
  skills: string[];
  commands: string[];
  agents: string[];
  mcpServers: string[];
  hooks: boolean;
}

export interface SetupSecretFinding {
  id: string;
  itemName: string;
  kind: string;
  location: string;
  blocked: boolean;
  message: string;
}

export interface SetupPreviewItem {
  id: string;
  kind: string;
  name: string;
  status: "new" | "unchanged" | "conflict";
  detail?: string;
  warnings: string[];
}

export interface SetupPreview {
  digest: string;
  name?: string;
  items: SetupPreviewItem[];
}

export interface PluginPreview {
  name: string;
  version?: string;
  description?: string;
  digest: string;
  sourceLine: string;
  components: Array<{ kind: string; name: string }>;
  warnings: string[];
  alreadyInstalled: boolean;
}

export interface MokunPluginEntry {
  name: string;
  version?: string;
  sourceLine: string;
  active: boolean;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const names = (value: unknown): string[] =>
  list(value).flatMap((entry) => (isRecord(entry) && text(entry.name) ? [text(entry.name)] : []));

export function readSetupCandidates(raw: unknown): SetupCandidates {
  const record = isRecord(raw) ? raw : {};
  return {
    skills: list(record.skills).flatMap((entry) =>
      isRecord(entry) && text(entry.id)
        ? [
            {
              id: text(entry.id),
              name: text(entry.name) || text(entry.id),
              ...(text(entry.description) ? { description: text(entry.description) } : {})
            }
          ]
        : []
    ),
    commands: names(record.commands),
    agents: names(record.agents),
    mcpServers: list(record.mcpServers).flatMap((entry) =>
      isRecord(entry) && text(entry.name)
        ? [
            {
              name: text(entry.name),
              ...(text(entry.url) || text(entry.command)
                ? { detail: text(entry.url) || text(entry.command) }
                : {})
            }
          ]
        : []
    ),
    hookCommandCount:
      isRecord(record.hooks) && typeof record.hooks.commandCount === "number"
        ? record.hooks.commandCount
        : 0
  };
}

/** Everything ticked except hooks — those are opt-in. */
export function defaultSetupSelection(candidates: SetupCandidates): SetupSelection {
  return {
    skills: candidates.skills.map((skill) => skill.id),
    commands: [...candidates.commands],
    agents: [...candidates.agents],
    mcpServers: candidates.mcpServers.map((server) => server.name),
    hooks: false
  };
}

export function readSecretFindings(raw: unknown): SetupSecretFinding[] {
  const record = isRecord(raw) ? raw : {};
  return list(record.findings).flatMap((entry) =>
    isRecord(entry) && text(entry.id)
      ? [
          {
            id: text(entry.id),
            itemName: text(entry.itemName),
            kind: text(entry.kind),
            location: text(entry.location),
            blocked: entry.blocked === true,
            message: text(entry.message)
          }
        ]
      : []
  );
}

/** Findings that still need include/exclude from the user. */
export function undecidedFindings(
  findings: readonly SetupSecretFinding[],
  decisions: Readonly<Record<string, "include" | "exclude">>
): SetupSecretFinding[] {
  return findings.filter((finding) => !finding.blocked && decisions[finding.id] === undefined);
}

export function readSetupPreview(raw: unknown): SetupPreview | null {
  const preview = isRecord(raw) && isRecord(raw.preview) ? raw.preview : null;
  if (!preview || !text(preview.digest)) return null;
  return {
    digest: text(preview.digest),
    ...(text(preview.name) ? { name: text(preview.name) } : {}),
    items: list(preview.items).flatMap((entry) => {
      if (!isRecord(entry) || !text(entry.id)) return [];
      const status =
        entry.status === "unchanged" || entry.status === "conflict" ? entry.status : "new";
      return [
        {
          id: text(entry.id),
          kind: text(entry.kind),
          name: text(entry.name),
          status,
          ...(text(entry.detail) ? { detail: text(entry.detail) } : {}),
          warnings: list(entry.warnings).filter((w): w is string => typeof w === "string")
        }
      ];
    })
  };
}

export function setupImportSummary(raw: unknown): { ok: boolean; message: string } {
  const record = isRecord(raw) ? raw : {};
  if (text(record.error)) return { ok: false, message: text(record.error) };
  const installed = list(record.installed).length;
  const unchanged = list(record.unchanged).length;
  const errors = list(record.errors).filter(isRecord);
  let message: string = uiText("app.domain.setupImport.imported", { count: installed });
  if (unchanged > 0)
    message = uiText("app.domain.setupImport.withUnchanged", { base: message, count: unchanged });
  if (errors.length > 0) {
    message = uiText("app.domain.setupImport.withFailed", {
      base: message,
      count: errors.length,
      error: text(errors[0]?.error)
    });
  }
  return { ok: errors.length === 0, message };
}

function sourceLine(source: unknown): string {
  if (!isRecord(source)) return "";
  const at = text(source.commit).slice(0, 7) || text(source.ref);
  const dir = text(source.dir) ? `/${text(source.dir)}` : "";
  return `${text(source.owner)}/${text(source.repo)}${dir}${at ? ` @ ${at}` : ""}`;
}

export function readPluginPreview(raw: unknown): PluginPreview | null {
  const preview = isRecord(raw) && isRecord(raw.preview) ? raw.preview : null;
  if (!preview || !text(preview.name) || !text(preview.digest)) return null;
  return {
    name: text(preview.name),
    ...(text(preview.version) ? { version: text(preview.version) } : {}),
    ...(text(preview.description) ? { description: text(preview.description) } : {}),
    digest: text(preview.digest),
    sourceLine: sourceLine(preview.source),
    components: list(preview.components).flatMap((entry) =>
      isRecord(entry) ? [{ kind: text(entry.kind), name: text(entry.name) }] : []
    ),
    warnings: list(preview.warnings).flatMap((entry) =>
      isRecord(entry) && text(entry.message) ? [text(entry.message)] : []
    ),
    alreadyInstalled: isRecord(preview.existing) && preview.existing.unchanged === true
  };
}

export function readMokunPlugins(raw: unknown): MokunPluginEntry[] {
  const record = isRecord(raw) ? raw : {};
  return list(record.plugins).flatMap((entry) =>
    isRecord(entry) && text(entry.name)
      ? [
          {
            name: text(entry.name),
            ...(text(entry.version) ? { version: text(entry.version) } : {}),
            sourceLine: sourceLine(entry.source),
            active: entry.active !== false
          }
        ]
      : []
  );
}

/** `{ success: false, error }` envelopes from the setup/plugin methods. */
export function readActionError(raw: unknown, fallback: string): string | null {
  if (!isRecord(raw)) return fallback;
  if (raw.success === false) return text(raw.error) || fallback;
  return null;
}
