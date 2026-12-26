/** What a probe learns about signing in: the challenge, OAuth metadata and the registration path. */

import {
  discoverAuthorizationServerMetadata,
  discoverOAuthProtectedResourceMetadata,
  type AuthorizationServerMetadata,
  type OAuthProtectedResourceMetadata
} from "@modelcontextprotocol/client";

import type { McpOAuthConfig } from "../contracts/mcp-types.js";
import type { FetchLike } from "../utils/url-guard.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import type {
  McpProbeAuthorizationServer,
  McpProbeRegistration,
  McpProbeReport
} from "./mcp-preflight.js";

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

export interface Observed {
  status?: number;
  /** Guard refusal on an MCP-origin request (the SDK wraps the thrown error). */
  blocked?: string;
  resourceMetadataUrl?: URL;
  scope?: string;
}

export async function discoverAuth(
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
