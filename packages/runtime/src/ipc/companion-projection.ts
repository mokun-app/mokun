import { redactSettingsForPersistence } from "../settings/settings-redaction.js";
import { isRecord, asScalarString } from "../utils/unknown-record.js";
import { grantKindLabel, toolKindLabel } from "../agent/agent-runs/grant-summary.js";
import { PHONE_SHORT_CODES, pathFreeReason } from "../agent/agent-runs/diagnostic-text.js";
import type { IpcClientAuthTier } from "./method-risk-map.js";

/** Diagnostics in the phone's form: without the subjects that stay home, worded for the phone. */
function withoutDiagnosticPaths(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry): unknown => {
    if (!isRecord(entry) || !PHONE_SHORT_CODES.has(String(entry.code))) return entry;
    const { subject: _subject, text, ...rest } = entry;
    // The sentence may name the path or a step only this computer offers: the short form takes its place.
    const short = typeof rest.textShort === "string" ? { text: rest.textShort } : {};
    return { ...rest, ...(text === undefined ? {} : short), subject: "" };
  });
}

/** A refused start's problems, in the phone's form like any other. */
function withoutBlockedPaths(result: Record<string, unknown>): Record<string, unknown> {
  const blocked = result.blocked;
  return isRecord(blocked)
    ? { ...result, blocked: { ...blocked, problems: withoutDiagnosticPaths(blocked.problems) } }
    : result;
}

/** An occurrence that did not run keeps its code and time; a folder or command subject stays home. */
function withoutDidNotRunPath(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return (withoutDiagnosticPaths([value]) as unknown[])[0];
}

/** A worded reason without its path; free text has no short form and is left out. */
function shortReason(value: Record<string, unknown>): Record<string, unknown> {
  const { reasonText: _text, reasonTextShort, ...rest } = value;
  return typeof reasonTextShort === "string"
    ? { ...rest, reasonText: reasonTextShort, reasonTextShort }
    : rest;
}

/** Waiting triggers keep their times; the reason (a `code:subject` list) is redacted like any other. */
function withoutPendingPaths(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((entry): unknown =>
    isRecord(entry) && typeof entry.reason === "string"
      ? {
          ...shortReason(entry),
          reason: redactReasonForCompanion(pathFreeReason(entry.reason))
        }
      : entry
  );
}

/** Agent-row facts that name a Mac path or command in their subject. */
function withoutRowPaths(entry: Record<string, unknown>): Record<string, unknown> {
  return {
    ...entry,
    ...("diagnostics" in entry ? { diagnostics: withoutDiagnosticPaths(entry.diagnostics) } : {}),
    ...("didNotRun" in entry ? { didNotRun: withoutDidNotRunPath(entry.didNotRun) } : {}),
    ...("pending" in entry ? { pending: withoutPendingPaths(entry.pending) } : {})
  };
}

/** A folder trigger keeps its one-line summary; the Mac path and pattern stay home. */
function withoutTriggerPaths(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  return value.map((trigger): unknown => {
    if (!isRecord(trigger) || trigger.kind !== "folder") return trigger;
    const { path: _path, pattern: _pattern, ...rest } = trigger;
    return rest;
  });
}

/**
 * A reason a phone may read: no absolute path (POSIX, home, drive, UNC), no
 * quoted or backticked span (where a command or file name sits). Structure only.
 */
const REASON_REDACTIONS: readonly RegExp[] = [
  /`[^`]*`/gu,
  /"[^"]*"/gu,
  /'[^']*[\\/][^']*'/gu,
  /(?<![\w.])(?:[A-Za-z]:[\\/]|\\\\|~[\\/]|\/)[^\s"'`,;)]+/gu
];

export function redactReasonForCompanion(reason: string): string {
  return REASON_REDACTIONS.reduce((text, pattern) => text.replace(pattern, () => "…"), reason);
}

/** Grant rules, instructions and tool lists name Mac paths and commands; a phone reads kind labels. */
function withoutGrantRules(
  entry: Record<string, unknown>,
  locale: unknown
): Record<string, unknown> {
  const {
    grants: _grants,
    grantLastUsedAt: _lastUsed,
    grantSuggestions: _suggestions,
    script: _script,
    path: _path,
    prompt: _prompt,
    tools: _tools,
    ...rest
  } = entry;
  const grantLabels: unknown = entry.grantLabels;
  const labels = Array.isArray(grantLabels)
    ? grantLabels.map((grant: unknown): unknown =>
        isRecord(grant)
          ? { rule: "", label: grantKindLabel(asScalarString(grant.rule), locale) }
          : grant
      )
    : undefined;
  return {
    ...withoutRowPaths(rest),
    ...(labels ? { grantLabels: labels } : {}),
    ...("triggers" in entry ? { triggers: withoutTriggerPaths(entry.triggers) } : {})
  };
}

/** The code of a skipped occurrence: its reason is always `code` or `code:detail`, never free text. */
function skipCode(status: unknown, reason: unknown): string[] {
  if (status !== "skipped" || typeof reason !== "string") return [];
  const code = reason.split(":", 1)[0]!;
  return /^[a-z_]+$/.test(code) ? [code] : [];
}

/** A run without what a dry run planned and the rules it used (commands, files, grants). */
function withoutRunDetails(run: unknown): unknown {
  if (!isRecord(run)) return run;
  const {
    wouldDo: _wouldDo,
    neededGrants: _needed,
    usedGrants: _used,
    reason,
    deliveryError: _delivery,
    ...rest
  } = run;
  // A reason is free text (a tool error names paths and commands): the phone reads codes.
  const codes = Array.isArray(rest.problems)
    ? rest.problems.flatMap((problem: unknown) =>
        isRecord(problem) && typeof problem.code === "string" ? [problem.code] : []
      )
    : skipCode(rest.status, reason);
  const withCodes = {
    ...shortReason(rest),
    ...(codes.length > 0 ? { reasonCodes: [...new Set(codes)] } : {})
  };
  return "problems" in withCodes
    ? { ...withCodes, problems: withoutDiagnosticPaths(withCodes.problems) }
    : withCodes;
}

function mapList(
  result: Record<string, unknown>,
  key: string,
  map: (item: unknown) => unknown
): Record<string, unknown> {
  const list: unknown = result[key];
  return Array.isArray(list)
    ? { ...result, [key]: list.map((item: unknown) => map(item)) }
    : result;
}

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

/** The agents state a phone reads: no trigger paths, rules or workspace folder. */
function projectAgentsStatus(
  result: Record<string, unknown>,
  locale: unknown
): Record<string, unknown> {
  const { workspace: _workspace, ...rest } = result;
  // The phone answers once: no standing rule, no path prefix, and a label for what is asked
  // without the command or file it names.
  const withWaiting = mapList(rest, "waiting", (entry) => {
    if (!isRecord(entry)) return entry;
    const { rememberRule: _rule, rememberPathPrefix: _prefix, dryRun, ...kept } = entry;
    return {
      ...kept,
      // A dry run's question keeps the server's claim; the call's arguments stay home.
      ...(isRecord(dryRun)
        ? { dryRun: typeof dryRun.hint === "string" ? { hint: dryRun.hint } : {} }
        : {}),
      ...(typeof kept.toolLabel === "string"
        ? {
            toolLabel: toolKindLabel(
              typeof kept.toolName === "string" ? kept.toolName : undefined,
              locale
            )
          }
        : {}),
      ...(typeof kept.reason === "string" ? { reason: redactReasonForCompanion(kept.reason) } : {})
    };
  });
  const withAgents = mapList(withWaiting, "agents", (entry) =>
    isRecord(entry) ? withoutRowPaths(entry) : entry
  );
  // The folder and what the system said of it stay home; the code still says what is wrong.
  return mapList(withAgents, "triggerDiagnostics", (entry) => {
    if (!isRecord(entry)) return entry;
    const { subject: _folder, detail: _detail, ...kept } = entry;
    return { ...kept, message: "" };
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
  if (method === "listAgents") {
    // Definition diagnostics name Mac paths and parser errors: the phone gets the count and the source.
    const listed = mapList(result, "diagnostics", (entry) =>
      isRecord(entry) ? { path: "", source: entry.source, message: "" } : entry
    );
    return mapList(listed, "agents", (agent) =>
      isRecord(agent) ? withoutGrantRules(agent, locale) : agent
    );
  }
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
  if (method === "listAgentInbox") return mapList(result, "runs", withoutRunDetails);
  if (method === "runAgent") return withoutBlockedPaths(result);
  if (method === "getAgentsStatus") return projectAgentsStatus(result, locale);
  if (method === "browserPaneLaunchpad") return projectLaunchpad(result);
  if (method === "browserPaneDevtools") return projectDevtools(result);
  if (method !== "getSettings") return result;
  return redactSettingsForPersistence(result);
}
