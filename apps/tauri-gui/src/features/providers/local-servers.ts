/**
 * The runtime's `discoverLocalServers` rows (`provider/local-server-discovery.ts`)
 * as the clients read them. The decoder is lenient: a row it cannot read is
 * skipped, a field it does not know is ignored, so an older or newer runtime
 * never blanks the list.
 */

import { isRecord } from "../../domain/is-record.js";

export type LocalServerStatus = "running" | "running-no-models" | "not-running";

export interface LocalServer {
  /** Stable server family (`lmstudio`, `ollama`, `vllm`, `openai-compatible`, …). */
  kind: string;
  name: string;
  baseUrl: string;
  /** Listed even when it is not running. */
  always: boolean;
  status: LocalServerStatus;
  models: string[];
  contextTokens?: number;
  /** The runtime provider that already points at this URL (`lmstudio`, `custom:<id>`, …). */
  configuredProviderId?: string;
}

function readStatus(value: unknown, modelCount: number): LocalServerStatus {
  if (value === "running" || value === "running-no-models" || value === "not-running") {
    return value;
  }
  return modelCount > 0 ? "running" : "not-running";
}

export function readLocalServer(value: unknown): LocalServer | null {
  if (!isRecord(value)) return null;
  const { kind, name, baseUrl } = value;
  if (typeof kind !== "string" || !kind || typeof name !== "string" || !name) return null;
  if (typeof baseUrl !== "string" || !baseUrl) return null;
  const models = Array.isArray(value.models)
    ? value.models.filter((model): model is string => typeof model === "string" && model !== "")
    : [];
  const contextTokens = value.contextTokens;
  const configured = value.configuredProviderId;
  return {
    kind,
    name,
    baseUrl,
    always: value.always === true,
    status: readStatus(value.status, models.length),
    models,
    ...(typeof contextTokens === "number" && Number.isFinite(contextTokens) && contextTokens > 0
      ? { contextTokens: Math.floor(contextTokens) }
      : {}),
    ...(typeof configured === "string" && configured ? { configuredProviderId: configured } : {})
  };
}

/** `{servers: [...]}` → the rows in the runtime's order; a server that is gone is never listed. */
export function readLocalServers(result: unknown): LocalServer[] {
  const rows = isRecord(result) && Array.isArray(result.servers) ? result.servers : [];
  return rows
    .map(readLocalServer)
    .filter(
      (server): server is LocalServer =>
        server !== null && (server.always || server.status !== "not-running")
    );
}
