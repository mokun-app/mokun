/**
 * The runtime's own catalogs in the caller's UI language: provider
 * descriptions (`listProviders`), connector card subtitles
 * (`listMcpConnectorCatalog`) and the seeded shared chat project's summary
 * (`listProjects`, `getChatProject`) and the built-in slash commands
 * (`listComposerCommands`). The English source stays where each
 * catalog is defined; the words come from `display-catalog/catalog-copy-*.ts`.
 */

import { catalogCopy } from "../display-catalog/catalog-copy.js";
import type { CatalogCopy } from "../display-catalog/catalog-copy-types.js";
import { type DisplayLocale } from "../utils/display-locale.js";
import { SHARED_CHAT_PROJECT_ID, SHARED_CHAT_SUMMARY } from "../workspace/chat-session-layout.js";
import { type ProviderType } from "../models/provider-types.js";
import { PROVIDER_REGISTRY } from "../models/provider-registry.js";
import { isRecord } from "../utils/unknown-record.js";

type Row = Record<string, unknown>;

function mapRows(value: unknown, change: (row: Row) => Row): unknown {
  if (!Array.isArray(value)) return value;
  const rows: readonly unknown[] = value;
  return rows.map((row) => (isRecord(row) ? change(row) : row));
}

/** A provider row's table key: its registry id, or `custom` for a user-added custom endpoint. */
function providerKey(row: Row): ProviderType | undefined {
  const { id, description } = row;
  if (typeof id === "string" && Object.hasOwn(PROVIDER_REGISTRY, id)) return id as ProviderType;
  return description === PROVIDER_REGISTRY.custom.description ? "custom" : undefined;
}

function localizedProvider(row: Row, copy: CatalogCopy): Row {
  const key = providerKey(row);
  return key && row.description === PROVIDER_REGISTRY[key].description
    ? { ...row, description: copy.providers[key] }
    : row;
}

function localizedConnector(row: Row, copy: CatalogCopy): Row {
  const subtitle = typeof row.id === "string" ? copy.connectors[row.id] : undefined;
  return subtitle ? { ...row, subtitle } : row;
}

/** A built-in command row; a skill or a command file keeps the words its author wrote. */
function localizedCommand(row: Row, copy: CatalogCopy): Row {
  if (row.source !== "builtin" || typeof row.id !== "string") return row;
  return Object.hasOwn(copy.commands, row.id) ? { ...row, ...copy.commands[row.id] } : row;
}

/** The shared chat project's summary, while it still is the seeded text. */
function localizedProject(row: Row, copy: CatalogCopy): Row {
  const shared = row.id === SHARED_CHAT_PROJECT_ID;
  return shared && row.summary === SHARED_CHAT_SUMMARY
    ? { ...row, summary: copy.sharedChatSummary }
    : row;
}

export const CATALOG_RESULT_METHODS = [
  "listProviders",
  "listMcpConnectorCatalog",
  "listProjects",
  "getChatProject",
  "listComposerCommands"
] as const;

export function localizeCatalogResult(
  method: string,
  result: unknown,
  locale: DisplayLocale
): unknown {
  const copy = catalogCopy(locale);
  if (!copy || !isRecord(result)) return result;
  const project = (row: Row) => localizedProject(row, copy);
  switch (method) {
    case "listProviders":
      return { ...result, providers: mapRows(result.providers, (r) => localizedProvider(r, copy)) };
    case "listMcpConnectorCatalog":
      return {
        ...result,
        connectors: mapRows(result.connectors, (r) => localizedConnector(r, copy))
      };
    case "listProjects":
      return {
        ...result,
        projects: mapRows(result.projects, project),
        ...(result.records !== undefined ? { records: mapRows(result.records, project) } : {})
      };
    case "getChatProject":
      return isRecord(result.project) ? { ...result, project: project(result.project) } : result;
    case "listComposerCommands":
      return { ...result, commands: mapRows(result.commands, (r) => localizedCommand(r, copy)) };
    default:
      return result;
  }
}
