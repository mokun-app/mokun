/**
 * The client side of one server process: the handlers for what the server sends
 * unasked and the `initialize` parameters it is greeted with.
 */

import path from "node:path";

import { JsonRpcStdioTransport } from "./jsonrpc-stdio.js";
import type { DiagnosticsLedger } from "./diagnostics-ledger.js";
import { toFileUri, fromFileUri } from "./synced-documents.js";
import type { DetectedServer, Diagnostic, DiagnosticSeverity } from "../contracts/lsp-types.js";

/** Server→client requests whose honest answer is "nothing to report". */
const ACKNOWLEDGED_SERVER_REQUESTS = [
  "client/registerCapability",
  "client/unregisterCapability",
  "window/workDoneProgress/create",
  "window/showMessageRequest",
  "workspace/diagnostic/refresh",
  "workspace/inlayHint/refresh",
  "workspace/codeLens/refresh",
  "workspace/semanticTokens/refresh"
] as const;

/** One `workspace/configuration` item: the dotted `section` looked up in the server's settings. */
function configurationSection(
  settings: Record<string, unknown> | undefined,
  item: unknown
): unknown {
  const section = (item as { section?: unknown } | null)?.section;
  if (typeof section !== "string" || section === "") return settings ?? null;
  let current: unknown = settings;
  for (const key of section.split(".")) {
    if (current === null || typeof current !== "object") return null;
    current = (current as Record<string, unknown>)[key];
  }
  return current ?? null;
}

function mapSeverity(value: number | undefined): DiagnosticSeverity {
  switch (value) {
    case 1:
      return "error";
    case 2:
      return "warning";
    case 3:
      return "info";
    case 4:
      return "hint";
    default:
      return "error";
  }
}

function mapDiagnostic(uri: string, raw: Record<string, unknown>): Diagnostic | null {
  const range = raw.range as { start?: { line?: number; character?: number } } | undefined;
  const message = typeof raw.message === "string" ? raw.message.trim() : "";
  if (!message || !range?.start) return null;
  return {
    filePath: fromFileUri(uri),
    line: (range.start.line ?? 0) + 1,
    column: (range.start.character ?? 0) + 1,
    message,
    severity: mapSeverity(typeof raw.severity === "number" ? raw.severity : undefined),
    ...(typeof raw.source === "string" ? { source: raw.source } : {})
  };
}

/** The server's problems for one document, without the entries that name no place or text. */
export function mapDiagnostics(uri: string, raw: Array<Record<string, unknown>>): Diagnostic[] {
  return raw
    .map((diagnostic) => mapDiagnostic(uri, diagnostic))
    .filter((diagnostic): diagnostic is Diagnostic => diagnostic !== null);
}

export function createServerTransport(
  server: DetectedServer,
  ledger: DiagnosticsLedger,
  workDone: Set<string>,
  onWorkBegin: () => void
): JsonRpcStdioTransport {
  const transport = new JsonRpcStdioTransport(server.id);
  transport.onNotification("textDocument/publishDiagnostics", (params) => {
    const record = params as {
      uri?: string;
      version?: number;
      diagnostics?: Array<Record<string, unknown>>;
    };
    if (!record.uri || !Array.isArray(record.diagnostics)) return;
    ledger.publish(record.uri, mapDiagnostics(record.uri, record.diagnostics), record.version);
  });
  transport.onNotification("$/progress", (params) => {
    const record = params as { token?: string | number; value?: { kind?: string } } | null;
    if (record?.token === undefined) return;
    const token = String(record.token);
    if (record.value?.kind === "begin") {
      workDone.add(token);
      onWorkBegin();
    } else if (record.value?.kind === "end") workDone.delete(token);
  });
  // Servers such as gopls and rust-analyzer stall on requests the client never answers.
  for (const method of ACKNOWLEDGED_SERVER_REQUESTS) transport.onRequest(method, () => null);
  transport.onRequest("workspace/configuration", (params) => {
    const items = (params as { items?: unknown[] } | null)?.items;
    return (Array.isArray(items) ? items : []).map((item) =>
      configurationSection(server.config.settings, item)
    );
  });
  transport.onRequest("workspace/workspaceFolders", () => [
    {
      uri: toFileUri(server.workspaceRoot),
      name: path.basename(server.workspaceRoot)
    }
  ]);
  transport.onRequest("workspace/applyEdit", () => ({
    applied: false,
    failureReason: "read-only client"
  }));
  return transport;
}

export function initializeParams(server: DetectedServer): Record<string, unknown> {
  const rootUri = toFileUri(server.workspaceRoot);
  return {
    processId: process.pid,
    rootUri,
    capabilities: {
      window: { workDoneProgress: true },
      workspace: { fileOperations: { willRename: true, didRename: true } },
      textDocument: {
        synchronization: { didOpen: true, didChange: true, didClose: true, didSave: true },
        publishDiagnostics: { versionSupport: true },
        ...(server.config.pullsDiagnostics ? { diagnostic: {} } : {}),
        definition: {},
        references: {},
        rename: {},
        hover: { contentFormat: ["markdown", "plaintext"] }
      }
    },
    workspaceFolders: [{ uri: rootUri, name: path.basename(server.workspaceRoot) }],
    ...(server.config.initOptions ? { initializationOptions: server.config.initOptions } : {})
  };
}
