/**
 * Presentation scalars for a `probeMcpServer` report: one headline, a tone and
 * a few plain lines. Mac and Tauri render these verbatim — no client derives
 * its own copy from the structured report.
 */

import type { McpProbeReport } from "./mcp-preflight.js";

export type McpProbeTone = "ok" | "attention" | "error";

export interface McpProbeSummary {
  headline: string;
  tone: McpProbeTone;
  lines: string[];
}

const HEADLINES: Record<McpProbeReport["status"], { headline: string; tone: McpProbeTone }> = {
  ready: { headline: "Reachable — no sign-in needed", tone: "ok" },
  needs_auth: {
    headline: "Reachable — sign-in opens in your browser when you add it",
    tone: "ok"
  },
  needs_client_config: {
    headline: "Reachable — this server needs an OAuth client configured",
    tone: "attention"
  },
  unreachable: { headline: "Could not reach the server", tone: "error" },
  blocked: { headline: "Blocked by Mokun's URL guard", tone: "error" },
  error: { headline: "Connection test failed", tone: "error" }
};

const REGISTRATION_LINES: Record<McpProbeReport["auth"]["registration"], string | null> = {
  not_needed: null,
  pre_registered: "Client: the configured oauth.clientId",
  client_metadata: "Client: the configured client metadata document (CIMD)",
  dynamic: "Client: Mokun registers itself (dynamic client registration)",
  manual_required:
    'Client: none available — add "oauth": { "clientId": … } or "clientMetadataUrl" to the server JSON'
};

function yesNo(value: boolean): string {
  return value ? "yes" : "no";
}

const STDIO_HEADLINES: Partial<Record<McpProbeReport["status"], string>> = {
  ready: "Started — the server answered",
  error: "The server did not start"
};

export function summarizeMcpProbeReport(report: McpProbeReport): McpProbeSummary {
  const lines: string[] = [];
  if (report.server) {
    const name = [report.server.name, report.server.version].filter(Boolean).join(" ");
    const parts = [
      name || "unnamed server",
      report.server.protocolVersion ? `protocol ${report.server.protocolVersion}` : null,
      report.server.capabilities.length ? report.server.capabilities.join(", ") : null
    ].filter(Boolean);
    lines.push(`Server: ${parts.join(" · ")}`);
  }
  if (report.tools) {
    const readOnly = report.tools.items.filter((tool) => tool.readOnlyHint === true).length;
    const destructive = report.tools.items.filter((tool) => tool.destructiveHint === true).length;
    const more = report.tools.truncated ? "+" : "";
    lines.push(
      `Tools: ${report.tools.count}${more} (${readOnly} read-only, ${destructive} destructive)`
    );
  }
  if (report.auth.required) {
    const scopes = report.auth.requiredScopes.length
      ? ` · scopes ${report.auth.requiredScopes.join(" ")}`
      : "";
    lines.push(`Sign-in required (HTTP ${report.httpStatus ?? 401})${scopes}`);
  }
  for (const server of report.auth.authorizationServers) {
    lines.push(
      `Authorization server ${server.issuer}: PKCE S256 ${yesNo(server.pkceS256)}, ` +
        `dynamic registration ${yesNo(server.dynamicRegistration)}, ` +
        `client metadata documents ${yesNo(server.clientMetadataDocument)}`
    );
  }
  const registration = REGISTRATION_LINES[report.auth.registration];
  if (registration) lines.push(registration);
  for (const warning of report.warnings) lines.push(warning.message);
  const headline = HEADLINES[report.status];
  const stdio = report.transport === "stdio" ? STDIO_HEADLINES[report.status] : undefined;
  return { ...headline, ...(stdio ? { headline: stdio } : {}), lines };
}
