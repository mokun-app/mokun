/**
 * Side-effect-free "Test connection" for a remote MCP server: reachability,
 * MCP initialize (protocol, server info, capabilities), whether auth is
 * required (401 + `WWW-Authenticate` on initialize or on the first
 * authenticated request after it), RFC 9728 protected-resource and
 * RFC 8414 authorization-server metadata (PKCE S256, DCR, CIMD, scopes), and
 * the tool list with annotations when it is readable without auth.
 *
 * Nothing is persisted, no client is registered, no browser opens. Every
 * request goes through the same URL guard as a real connection
 * (`utils/url-guard.ts`), so a probe can never reach what a connect could not.
 * IPC: `probeMcpServer` (`ipc/processors/mcp-processor.ts`).
 */

import {
  StreamableHTTPClientTransport,
  discoverAuthorizationServerMetadata,
  discoverOAuthProtectedResourceMetadata,
  extractWWWAuthenticateParams,
  type AuthorizationServerMetadata,
  type OAuthProtectedResourceMetadata
} from "@modelcontextprotocol/client";

import { createMcpClient, resolveMcpVersionNegotiation } from "./mcp-capabilities.js";
import { summarizeMcpProbeReport, type McpProbeSummary } from "./mcp-preflight-summary.js";
import {
  McpUrlGuardError,
  createGuardedMcpFetch,
  type FetchLike,
  type ResolveHost
} from "../utils/url-guard.js";
import type { McpOAuthConfig } from "../contracts/mcp-types.js";
import { capabilityNames, listProbeTools, type McpProbeTool } from "./mcp-preflight-tools.js";
import { probeStdioServer } from "./mcp-preflight-stdio.js";
import { McpSecretMissingError } from "./mcp-secret-refs.js";
import { expandMcpLaunchSecrets, type McpSecretLookup } from "./mcp-secret-vault.js";
import { MCP_SSE_UNSUPPORTED } from "./validator.js";
import {
  describeCut,
  opClass,
  recordDuration,
  resolveDeadline,
  type OpClass,
  type ResolvedDeadline
} from "../utils/learned-deadline.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export type McpProbeStatus =
  "ready" | "needs_auth" | "needs_client_config" | "unreachable" | "blocked" | "error";

export type McpProbeRegistration =
  "not_needed" | "pre_registered" | "client_metadata" | "dynamic" | "manual_required";

export interface McpProbeAuthorizationServer {
  issuer: string;
  pkceS256: boolean;
  dynamicRegistration: boolean;
  clientMetadataDocument: boolean;
  refreshTokens: boolean;
  scopesSupported: string[];
}

export type { McpProbeTool };

export interface McpProbeReport {
  url: string;
  transport: "streamable-http" | "stdio";
  status: McpProbeStatus;
  /** Last HTTP status seen from the MCP endpoint (absent: no response at all). */
  httpStatus?: number;
  initialize: "ok" | "auth_required" | "failed";
  server?: {
    name?: string;
    version?: string;
    protocolVersion?: string;
    capabilities: string[];
  };
  auth: {
    required: boolean;
    resource?: string;
    resourceMetadataUrl?: string;
    requiredScopes: string[];
    scopesSupported: string[];
    authorizationServers: McpProbeAuthorizationServer[];
    registration: McpProbeRegistration;
  };
  tools?: { count: number; truncated: boolean; items: McpProbeTool[] };
  warnings: Array<{ code: string; message: string }>;
  durationMs: number;
  /** Presentation scalars the clients render verbatim. */
  summary?: McpProbeSummary;
}

/** What to probe: the URL plus the headers / OAuth options a connect would use. */
export interface McpProbeTarget {
  url: string;
  /** `sse` is refused with `MCP_SSE_UNSUPPORTED`. */
  transport?: "streamable-http" | "sse";
  headers?: Record<string, string>;
  oauth?: McpOAuthConfig;
}

/** A local server the probe launches the way a real connect would. */
export interface McpStdioProbeTarget {
  command: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  timeoutMs?: number;
  /** Where `${secret:…}` references are read from; default: the shared vault. */
  secretLookup?: McpSecretLookup;
}

export function isStdioProbeTarget(
  target: McpProbeTarget | McpStdioProbeTarget
): target is McpStdioProbeTarget {
  return "command" in target;
}

export interface McpProbeInput extends McpProbeTarget {
  timeoutMs?: number;
  /** Where `${secret:…}` references are read from; default: the shared vault. */
  secretLookup?: McpSecretLookup;
  /** Test seams. */
  baseFetch?: FetchLike;
  resolveHost?: ResolveHost;
}

/**
 * Probe deadline until enough probes have been timed; one class for all hosts (a probe has no server name yet).
 * @provenance prior
 */
const PROBE_PRIOR_MS = 15_000;
/**
 * Safety cap: what one unreachable host may cost a single probe, however often probes timed out.
 * @provenance cap
 */
const PROBE_DEADLINE_CEILING_MS = 60_000;
const MAX_AUTH_SERVERS = 3; // @provenance cap

function splitScopes(value: string | undefined): string[] {
  return [...new Set((value ?? "").split(/\s+/).filter(Boolean))];
}

function summarizeAuthServer(metadata: AuthorizationServerMetadata): McpProbeAuthorizationServer {
  return {
    issuer: metadata.issuer,
    pkceS256: metadata.code_challenge_methods_supported?.includes("S256") === true,
    dynamicRegistration: typeof metadata.registration_endpoint === "string",
    clientMetadataDocument: metadata.client_id_metadata_document_supported === true,
    refreshTokens: metadata.grant_types_supported?.includes("refresh_token") === true,
    scopesSupported: metadata.scopes_supported ?? []
  };
}

/** Registration path a connect would take — same priority as `MokunOAuthProvider`. */
export function resolveProbeRegistration(
  required: boolean,
  servers: McpProbeAuthorizationServer[],
  oauth: McpOAuthConfig | undefined
): McpProbeRegistration {
  if (!required) return "not_needed";
  if (oauth?.clientId?.trim()) return "pre_registered";
  if (oauth?.clientMetadataUrl?.trim() && servers.some((s) => s.clientMetadataDocument)) {
    return "client_metadata";
  }
  if (servers.some((s) => s.dynamicRegistration)) return "dynamic";
  return "manual_required";
}

interface Observed {
  status?: number;
  /** Guard refusal on an MCP-origin request (the SDK wraps the thrown error). */
  blocked?: string;
  resourceMetadataUrl?: URL;
  scope?: string;
}

export async function probeMcpServer(
  input: McpProbeInput | McpStdioProbeTarget
): Promise<McpProbeReport> {
  const report = isStdioProbeTarget(input)
    ? await probeStdioServer(input)
    : await probeRemote(input);
  return { ...report, summary: summarizeMcpProbeReport(report) };
}

/** A caller's own timeout is authoritative; otherwise the learned deadline for probes. */
function probeDeadline(key: OpClass, timeoutMs: number | undefined): ResolvedDeadline {
  if (timeoutMs !== undefined) return { ms: timeoutMs, basis: "prior", samples: 0, backoff: 0 };
  return resolveDeadline(key, {
    floorMs: PROBE_PRIOR_MS,
    ceilingMs: PROBE_DEADLINE_CEILING_MS,
    priorMs: PROBE_PRIOR_MS
  });
}

function recordProbe(
  key: OpClass,
  deadline: ResolvedDeadline,
  cut: boolean,
  report: McpProbeReport
): void {
  if (cut) return recordDuration(key, deadline.ms, "timeout");
  const answered = report.initialize === "ok" || report.initialize === "auth_required";
  recordDuration(key, report.durationMs, answered ? "ok" : "error");
}

/** Why a target is not dialed at all: an unsupported transport or a URL that is not http(s). */
function probeTargetRefusal(input: McpProbeTarget): { code: string; message: string } | null {
  if (input.transport === "sse") {
    return { code: "unsupported_transport", message: MCP_SSE_UNSUPPORTED };
  }
  try {
    const { protocol } = new URL(input.url);
    if (protocol === "http:" || protocol === "https:") return null;
    return { code: "invalid_url", message: "An MCP server URL must use http or https." };
  } catch (error) {
    return { code: "invalid_url", message: unknownErrorMessage(error) };
  }
}

/** Expands `${secret:…}` / env placeholders first; a missing secret is a start failure the user can act on. */
async function probeRemote(input: McpProbeInput): Promise<McpProbeReport> {
  try {
    const expanded = await expandMcpLaunchSecrets(
      { name: "preflight", url: input.url, ...(input.headers ? { headers: input.headers } : {}) },
      input.secretLookup
    );
    const report = await runProbe({
      ...input,
      url: expanded.url,
      headers: expanded.headers ?? {}
    });
    return { ...report, url: input.url };
  } catch (error) {
    if (!(error instanceof McpSecretMissingError)) throw error;
    return {
      url: input.url,
      transport: "streamable-http",
      status: "error",
      initialize: "failed",
      auth: {
        required: false,
        requiredScopes: [],
        scopesSupported: [],
        authorizationServers: [],
        registration: "not_needed"
      },
      warnings: [{ code: "secret_missing", message: error.message }],
      durationMs: 0
    };
  }
}

async function runProbe(input: McpProbeInput): Promise<McpProbeReport> {
  const started = Date.now();
  const transport = "streamable-http" as const;
  const warnings: McpProbeReport["warnings"] = [];
  const base = (status: McpProbeStatus): McpProbeReport => ({
    url: input.url,
    transport,
    status,
    initialize: "failed",
    auth: {
      required: false,
      requiredScopes: [],
      scopesSupported: [],
      authorizationServers: [],
      registration: "not_needed"
    },
    warnings,
    durationMs: Date.now() - started
  });

  const refusal = probeTargetRefusal(input);
  if (refusal) {
    warnings.push(refusal);
    return base("error");
  }
  const serverUrl = new URL(input.url);

  const controller = new AbortController();
  const learned = input.timeoutMs === undefined;
  const key = opClass("mcp", "preflight", transport);
  const deadline = probeDeadline(key, input.timeoutMs);
  const timer = setTimeout(
    () => controller.abort(new Error(`MCP preflight timed out (${describeCut(deadline)})`)),
    deadline.ms
  );
  timer.unref?.();
  const observed: Observed = {};
  const fetchFn = observingFetch(input, serverUrl, controller, observed);

  const report = base("error");
  try {
    const { blocked, challengedAfterConnect } = await connectAndInspect(
      report,
      input,
      serverUrl,
      { controller, deadline, observed, fetchFn },
      warnings
    );
    if (observed.status !== undefined) report.httpStatus = observed.status;
    report.auth.required = report.initialize === "auth_required" || challengedAfterConnect;
    if (!blocked) await discoverAuth(report, serverUrl, observed, fetchFn, input.oauth, warnings);
    report.status = probeStatus(report, observed, blocked);
  } finally {
    clearTimeout(timer);
  }
  report.durationMs = Date.now() - started;
  if (learned) recordProbe(key, deadline, controller.signal.aborted, report);
  return report;
}

/** The guarded fetch, noting the same-origin status, guard refusal and auth challenge it saw. */
function observingFetch(
  input: McpProbeInput,
  serverUrl: URL,
  controller: AbortController,
  observed: Observed
): FetchLike {
  const guarded = createGuardedMcpFetch({
    serverUrl,
    ...(input.headers ? { configHeaders: input.headers } : {}),
    ...(input.baseFetch ? { baseFetch: input.baseFetch } : {}),
    ...(input.resolveHost ? { resolveHost: input.resolveHost } : {})
  });
  return async (url, init) => {
    const signal = init?.signal
      ? AbortSignal.any([init.signal, controller.signal])
      : controller.signal;
    const sameOrigin = new URL(String(url)).origin === serverUrl.origin;
    let response: Response;
    try {
      response = await guarded(url, { ...init, signal });
    } catch (error) {
      if (sameOrigin && error instanceof McpUrlGuardError) observed.blocked ??= error.message;
      throw error;
    }
    if (sameOrigin) {
      observed.status = response.status;
      if (response.status === 401 || response.status === 403) {
        const challenge = extractWWWAuthenticateParams(response);
        if (challenge.resourceMetadataUrl)
          observed.resourceMetadataUrl = challenge.resourceMetadataUrl;
        if (challenge.scope) observed.scope = challenge.scope;
      }
    }
    return response;
  };
}

interface ProbeConnection {
  controller: AbortController;
  deadline: ResolvedDeadline;
  observed: Observed;
  fetchFn: FetchLike;
}

/** Connects, reads the server's identity and tools, and fills the report's initialize state. */
async function connectAndInspect(
  report: McpProbeReport,
  input: McpProbeInput,
  serverUrl: URL,
  { controller, deadline, observed, fetchFn }: ProbeConnection,
  warnings: McpProbeReport["warnings"]
): Promise<{ blocked: boolean; challengedAfterConnect: boolean }> {
  let blocked = false;
  // A 2026 stateless server may answer discover / initialize anonymously and
  // challenge only the first authenticated request — that is a sign-in, not
  // a ready server with an unreadable tool list.
  let challengedAfterConnect = false;
  const client = createMcpClient("preflight", undefined, {
    versionNegotiation: resolveMcpVersionNegotiation(report.transport)
  });
  const options = { requestInit: { headers: input.headers ?? {} }, fetch: fetchFn };
  try {
    await client.connect(new StreamableHTTPClientTransport(serverUrl, options), {
      signal: controller.signal,
      timeout: deadline.ms
    });
    report.initialize = "ok";
    const version = client.getServerVersion();
    const protocolVersion = client.getNegotiatedProtocolVersion();
    report.server = {
      ...(version?.name ? { name: version.name } : {}),
      ...(version?.version ? { version: version.version } : {}),
      ...(protocolVersion ? { protocolVersion } : {}),
      capabilities: capabilityNames(client.getServerCapabilities())
    };
    if (client.getServerCapabilities()?.tools) {
      const tools = await listProbeTools(client, controller.signal);
      if ("error" in tools) {
        challengedAfterConnect = observed.status === 401 || observed.status === 403;
        if (!challengedAfterConnect) {
          warnings.push({ code: "tools_unavailable", message: unknownErrorMessage(tools.error) });
          report.tools = { count: 0, truncated: false, items: [] };
        }
      } else {
        report.tools = tools;
      }
    }
  } catch (error) {
    blocked = observed.blocked !== undefined || error instanceof McpUrlGuardError;
    const authStatus = observed.status === 401 || observed.status === 403;
    report.initialize = authStatus ? "auth_required" : "failed";
    if (!authStatus) {
      warnings.push({
        code: blocked ? "blocked" : observed.status ? `http_${observed.status}` : "unreachable",
        message: observed.blocked ?? unknownErrorMessage(error)
      });
    }
  } finally {
    await client.close().catch((error: unknown) => {
      console.debug?.("[mcp-preflight] close failed:", error);
    });
  }
  return { blocked, challengedAfterConnect };
}

function probeStatus(report: McpProbeReport, observed: Observed, blocked: boolean): McpProbeStatus {
  if (blocked) return "blocked";
  if (report.auth.required) {
    return report.auth.registration === "manual_required" ? "needs_client_config" : "needs_auth";
  }
  if (report.initialize === "ok") return "ready";
  return observed.status === undefined ? "unreachable" : "error";
}

async function discoverAuth(
  report: McpProbeReport,
  serverUrl: URL,
  observed: Observed,
  fetchFn: FetchLike,
  oauth: McpOAuthConfig | undefined,
  warnings: McpProbeReport["warnings"]
): Promise<void> {
  const auth = report.auth;
  auth.requiredScopes = splitScopes(observed.scope);
  if (observed.resourceMetadataUrl)
    auth.resourceMetadataUrl = observed.resourceMetadataUrl.toString();

  let resourceMetadata: OAuthProtectedResourceMetadata | undefined;
  try {
    resourceMetadata = await discoverOAuthProtectedResourceMetadata(
      serverUrl,
      observed.resourceMetadataUrl
        ? { resourceMetadataUrl: observed.resourceMetadataUrl }
        : undefined,
      fetchFn
    );
  } catch (error) {
    if (auth.required) {
      warnings.push({ code: "resource_metadata_unavailable", message: unknownErrorMessage(error) });
    }
  }
  if (resourceMetadata) {
    auth.resource = resourceMetadata.resource;
    auth.scopesSupported = resourceMetadata.scopes_supported ?? [];
  }

  // RFC 9728 names the issuers; servers without it fall back to their own
  // origin (the SDK's legacy path), which a real connect would try too.
  const issuers = resourceMetadata?.authorization_servers?.length
    ? resourceMetadata.authorization_servers.slice(0, MAX_AUTH_SERVERS)
    : auth.required
      ? [new URL("/", serverUrl).toString()]
      : [];
  for (const issuer of issuers) {
    try {
      const metadata = await discoverAuthorizationServerMetadata(issuer, { fetchFn });
      if (!metadata) {
        warnings.push({
          code: "auth_server_metadata_unavailable",
          message: `No OAuth metadata at ${issuer}.`
        });
        continue;
      }
      const summary = summarizeAuthServer(metadata);
      if (!summary.pkceS256) {
        warnings.push({
          code: "pkce_s256_not_advertised",
          message: `${summary.issuer} does not advertise PKCE S256.`
        });
      }
      auth.authorizationServers.push(summary);
    } catch (error) {
      warnings.push({
        code: "auth_server_metadata_unavailable",
        message: unknownErrorMessage(error)
      });
    }
  }
  auth.registration = resolveProbeRegistration(auth.required, auth.authorizationServers, oauth);
  if (auth.required && auth.authorizationServers.length > 1) {
    warnings.push({
      code: "multiple_authorization_servers",
      message: "The server names more than one authorization server; Mokun uses the first."
    });
  }
}
