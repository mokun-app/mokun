import { redactSettingsForPersistence } from "../settings/settings-redaction.js";
import { isRecord } from "../utils/unknown-record.js";
import { mapList, projectAgentsResult } from "./companion-agents-projection.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";

/** The display fields of an MCP server a phone reads; commands, env, headers, urls and paths stay home. */
const MCP_SERVER_DISPLAY_FIELDS: readonly string[] = [
  "name",
  "transport",
  "enabled",
  "scope",
  "bundled",
  "surfaces",
  "connected"
];

function projectMcpServers(result: Record<string, unknown>): Record<string, unknown> {
  return mapList({ servers: result.servers }, "servers", (server) => {
    if (!isRecord(server)) return server;
    const kept: Record<string, unknown> = {};
    for (const key of MCP_SERVER_DISPLAY_FIELDS) if (key in server) kept[key] = server[key];
    if (Array.isArray(server.tools)) {
      kept.tools = server.tools.flatMap((tool: unknown) =>
        isRecord(tool) && typeof tool.name === "string"
          ? [
              {
                name: tool.name,
                ...(typeof tool.enabled === "boolean" ? { enabled: tool.enabled } : {})
              }
            ]
          : []
      );
    }
    return kept;
  });
}

/** The display fields of a chat project a phone reads; every path, grant and pending brief stays home. */
const PROJECT_DISPLAY_FIELDS: readonly string[] = [
  "id",
  "name",
  "icon",
  "color",
  "instructions",
  "summary",
  "pinned",
  "createdAt",
  "updatedAt",
  "lastViewedAt"
];

function pickFields(value: unknown, fields: readonly string[]): unknown {
  if (!isRecord(value)) return value;
  const kept: Record<string, unknown> = {};
  for (const key of fields) if (key in value) kept[key] = value[key];
  return kept;
}

/**
 * Project listings keep each catalog row (its `workspaceRoot` is the key the
 * phone deletes a project by); the full records and design folders reduce to
 * display fields.
 */
function projectProjectListing(result: Record<string, unknown>): Record<string, unknown> {
  const records = mapList(result, "records", (record) =>
    pickFields(record, PROJECT_DISPLAY_FIELDS)
  );
  return mapList(records, "designFolders", (folder) => pickFields(folder, PROJECT_DISPLAY_FIELDS));
}

/** What a phone reads of a Library file: its chat- or project-relative ref and display facts, no Mac path. */
const LIBRARY_ENTRY_DISPLAY_FIELDS: readonly string[] = [
  "path",
  "area",
  "size",
  "modifiedAt",
  "projectId",
  "sessionId",
  "sessionTitle",
  "specKind",
  "inContext",
  "origin"
];

/** The Library listing: entries reduce to display fields, projects to id and name (their roots stay home). */
function projectLibraryListing(result: Record<string, unknown>): Record<string, unknown> {
  const entries = mapList(result, "entries", (entry) =>
    pickFields(entry, LIBRARY_ENTRY_DISPLAY_FIELDS)
  );
  return mapList(entries, "projects", (project) => pickFields(project, ["id", "name"]));
}

/** Design page listings name each page by its absolute Mac path; the phone reads the chat-relative `ref`. */
function projectArtifactPreviews(result: Record<string, unknown>): Record<string, unknown> {
  return mapList(result, "units", (unit) =>
    isRecord(unit)
      ? mapList(unit, "pages", (page) => {
          if (!isRecord(page)) return page;
          const { absolutePath: _absolute, ...rest } = page;
          return rest;
        })
      : unit
  );
}

/**
 * Global-search artifact hits name a file by its absolute Mac path; the phone
 * reads the project-relative `path` and the chat that made it instead.
 */
function projectGlobalSearch(result: Record<string, unknown>): Record<string, unknown> {
  return mapList(result, "artifacts", (hit) => {
    if (!isRecord(hit)) return hit;
    const { absolutePath: _absolute, ...rest } = hit;
    return typeof rest.path === "string" ? { ...rest, id: rest.path } : rest;
  });
}

/** The phone reads the servers (address, port, since when, icon) and recent pages; commands and scripts stay on the Mac. */
function projectLaunchpad(result: Record<string, unknown>): Record<string, unknown> {
  const { scripts: _scripts, ...rest } = result;
  return mapList(rest, "servers", (server) =>
    isRecord(server)
      ? {
          url: server.url,
          port: server.port,
          startedAt: server.startedAt,
          ...(typeof server.favicon === "string" ? { favicon: server.favicon } : {})
        }
      : server
  );
}

/** The phone's drawer badges: the counts and the cursor; rows (page-written text, addresses) stay on the Mac. */
function projectDevtools(result: Record<string, unknown>): Record<string, unknown> {
  const { console: consoleLog, network, ...rest } = result;
  const counts = (log: unknown): unknown => (isRecord(log) ? { counts: log.counts } : undefined);
  return {
    ...rest,
    ...(consoleLog ? { console: counts(consoleLog) } : {}),
    ...(network ? { network: counts(network) } : {})
  };
}

/**
 * What a companion client may read back. Settings hold this Mac's provider and
 * search keys, and the phone only ever shows the thinking mode — so a
 * companion reads them redacted, whichever allowed method returns them.
 */
export function projectIpcResultForTier(
  method: string,
  tier: IpcClientAuthTier,
  result: unknown,
  locale?: unknown
): unknown {
  if (tier === "local" || !isRecord(result)) return result;
  const agents = projectAgentsResult(method, result, locale);
  if (agents) return agents;
  if (method === "getChatProject") {
    return "project" in result
      ? { ...result, project: pickFields(result.project, PROJECT_DISPLAY_FIELDS) }
      : result;
  }
  if (method === "listProjects") return projectProjectListing(result);
  if (method === "listChatArtifactPreviews") return projectArtifactPreviews(result);
  if (method === "listProjectArtifacts") return projectLibraryListing(result);
  if (method === "searchEverything") return projectGlobalSearch(result);
  if (method === "listMcpServers") return projectMcpServers(result);
  if (method === "browserPaneLaunchpad") return projectLaunchpad(result);
  if (method === "browserPaneDevtools") return projectDevtools(result);
  if (method !== "getSettings") return result;
  return redactSettingsForPersistence(result);
}
