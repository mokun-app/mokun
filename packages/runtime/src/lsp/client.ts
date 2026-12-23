import path from "node:path";

import { serverReadOnlyPaths } from "./server-paths.js";
import { JsonRpcStdioTransport, LSP_REQUEST_PRIOR_MS } from "./jsonrpc-stdio.js";
import { readDecodedText } from "../tools/workspace-write/text-file-codec.js";
import { DiagnosticsLedger } from "./diagnostics-ledger.js";
import {
  MAX_SYNCED_DOCUMENTS,
  SyncedDocuments,
  toFileUri,
  fromFileUri,
  type DocumentSync
} from "./synced-documents.js";
import type {
  DetectedServer,
  Diagnostic,
  DiagnosticSeverity,
  LspLocation,
  LspRenameResult,
  LspTextEdit
} from "./types.js";
import { unknownErrorMessage, noteSuppressedError } from "../utils/unknown-error.js";
import { opClass, recordDuration, sharedLatencyModel } from "../utils/learned-deadline.js";
import { IDLE_GRACE_START_MULTIPLE, IdleReaper, type IdleTimers } from "./idle-reaper.js";

/**
 * After a failed start the server is left alone this long instead of respawned on every call.
 * @provenance design
 */
const START_RETRY_COOLDOWN_MS = 15_000;

export { MAX_SYNCED_DOCUMENTS, languageIdForExtension } from "./synced-documents.js";
export type { DocumentSync } from "./synced-documents.js";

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

function mapLocation(raw: unknown): LspLocation | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as { uri?: string; range?: { start?: { line?: number; character?: number } } };
  if (!record.uri || !record.range?.start) return null;
  return {
    filePath: fromFileUri(record.uri),
    line: (record.range.start.line ?? 0) + 1,
    column: (record.range.start.character ?? 0) + 1
  };
}

function mapLocations(raw: unknown): LspLocation[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map(mapLocation).filter((location): location is LspLocation => location !== null);
  }
  const single = mapLocation(raw);
  return single ? [single] : [];
}

function mapTextEdits(filePath: string, raw: unknown): LspTextEdit[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const record = entry as {
      range?: {
        start?: { line?: number; character?: number };
        end?: { line?: number; character?: number };
      };
      newText?: string;
    };
    if (!record.range?.start || !record.range.end) return [];
    return [
      {
        filePath,
        startLine: (record.range.start.line ?? 0) + 1,
        startColumn: (record.range.start.character ?? 0) + 1,
        endLine: (record.range.end.line ?? 0) + 1,
        endColumn: (record.range.end.character ?? 0) + 1,
        newText: typeof record.newText === "string" ? record.newText : ""
      }
    ];
  });
}

/**
 * Hover `contents` is `MarkupContent`, a `MarkedString` (string or
 * `{language, value}`) or an array of them — flatten all three to text.
 */
export function hoverContentsToText(contents: unknown): string {
  if (typeof contents === "string") return contents.trim();
  if (Array.isArray(contents)) {
    return contents
      .map((part) => hoverContentsToText(part))
      .filter(Boolean)
      .join("\n\n");
  }
  if (contents && typeof contents === "object") {
    const record = contents as { value?: unknown; language?: unknown };
    if (typeof record.value !== "string") return "";
    const value = record.value.trim();
    return typeof record.language === "string" && value
      ? `\`\`\`${record.language}\n${value}\n\`\`\``
      : value;
  }
  return "";
}

/**
 * A `WorkspaceEdit` as text edits. A `documentChanges` entry that creates,
 * renames or deletes a file cannot be applied here, and applying only its text
 * edits would leave the project half-renamed — so it refuses the whole result.
 */
export function workspaceEditToRenameResult(result: unknown): LspRenameResult {
  const edit = result as
    | {
        changes?: Record<string, unknown[]>;
        documentChanges?: unknown[];
      }
    | null
    | undefined;
  if (Array.isArray(edit?.documentChanges)) {
    const edits: LspTextEdit[] = [];
    for (const change of edit.documentChanges) {
      if (!change || typeof change !== "object") continue;
      const record = change as {
        kind?: string;
        textDocument?: { uri?: string };
        edits?: unknown[];
      };
      if (typeof record.kind === "string") {
        return {
          status: "refused",
          message: `The language server's rename also needs a file operation (${record.kind}), which is not supported. Nothing was changed.`
        };
      }
      if (record.textDocument?.uri) {
        edits.push(...mapTextEdits(fromFileUri(record.textDocument.uri), record.edits));
      }
    }
    if (edits.length > 0) return { status: "edits", edits };
  }
  if (edit?.changes) {
    const edits = Object.entries(edit.changes).flatMap(([uri, list]) =>
      mapTextEdits(fromFileUri(uri), list)
    );
    if (edits.length > 0) return { status: "edits", edits };
  }
  return {
    status: "refused",
    message: "The language server returned no edits for this rename: it cannot rename the symbol."
  };
}

/** A rename answer with, per edited file (resolved path), the text its positions refer to. */
export type AnsweredRename =
  | Extract<LspRenameResult, { status: "refused" }>
  | { status: "edits"; edits: LspTextEdit[]; answeredTexts: ReadonlyMap<string, string> };

/**
 * A file the server never held is one it read from disk itself; what it read is
 * taken to be the file's text as the answer arrives.
 */
async function withAnsweredTexts(
  result: LspRenameResult,
  heldTexts: Map<string, string>
): Promise<AnsweredRename> {
  if (result.status === "refused") return result;
  for (const filePath of new Set(result.edits.map((edit) => path.resolve(edit.filePath)))) {
    if (heldTexts.has(filePath)) continue;
    try {
      heldTexts.set(filePath, await readDecodedText(filePath));
    } catch (error) {
      // Without a text the file cannot pass the check before writing.
      noteSuppressedError("client.withAnsweredTexts", error, "probe");
    }
  }
  return { ...result, answeredTexts: heldTexts };
}

export class LspClient {
  readonly ledger = new DiagnosticsLedger();
  private transport: JsonRpcStdioTransport;
  private initialized = false;
  private connecting: Promise<void> | null = null;
  private retryAfter = 0;
  private readonly documents = new SyncedDocuments(
    (method, params) => this.transport.notify(method, params),
    () => this.ledger.currentSeq()
  );
  /** Work-done progress tokens the server has begun and not ended (project loading, indexing). */
  private readonly workDone = new Set<string>();
  /** Set once navigation answers proved stable; a new progress `begin` or a restart clears it. */
  settled = false;
  private readonly idle: IdleReaper;
  /** The shutdown of an idle server in progress; a call waits for it before starting afresh. */
  private reaping: Promise<void> | null = null;

  constructor(
    private readonly server: DetectedServer,
    idleTimers?: IdleTimers
  ) {
    this.transport = this.createTransport();
    this.idle = new IdleReaper(
      {
        graceMs: () => this.idleGraceMs(),
        isBusy: () => this.isBusy,
        reap: () => {
          this.reaping = this.shutdown().finally(() => {
            this.reaping = null;
          });
        }
      },
      idleTimers
    );
  }

  private get startClass() {
    return opClass("lsp", "start", this.server.id);
  }

  private idleGraceMs(): number | undefined {
    const slowestStart = sharedLatencyModel().worstCaseMs(this.startClass);
    return slowestStart === undefined ? undefined : slowestStart * IDLE_GRACE_START_MULTIPLE;
  }

  private createTransport(): JsonRpcStdioTransport {
    const transport = new JsonRpcStdioTransport(this.server.id);
    transport.onNotification("textDocument/publishDiagnostics", (params) => {
      const record = params as {
        uri?: string;
        version?: number;
        diagnostics?: Array<Record<string, unknown>>;
      };
      if (!record.uri || !Array.isArray(record.diagnostics)) return;
      const mapped = record.diagnostics
        .map((diagnostic) => mapDiagnostic(record.uri!, diagnostic))
        .filter((diagnostic): diagnostic is Diagnostic => diagnostic !== null);
      this.ledger.publish(record.uri, mapped, record.version);
    });
    transport.onNotification("$/progress", (params) => {
      const record = params as { token?: string | number; value?: { kind?: string } } | null;
      if (record?.token === undefined) return;
      const token = String(record.token);
      if (record.value?.kind === "begin") {
        this.workDone.add(token);
        this.settled = false;
      } else if (record.value?.kind === "end") this.workDone.delete(token);
    });
    // Servers such as gopls and rust-analyzer stall on requests the client never answers.
    for (const method of ACKNOWLEDGED_SERVER_REQUESTS) transport.onRequest(method, () => null);
    transport.onRequest("workspace/configuration", (params) => {
      const items = (params as { items?: unknown[] } | null)?.items;
      return (Array.isArray(items) ? items : []).map((item) =>
        configurationSection(this.server.config.settings, item)
      );
    });
    transport.onRequest("workspace/workspaceFolders", () => [
      {
        uri: toFileUri(this.server.workspaceRoot),
        name: path.basename(this.server.workspaceRoot)
      }
    ]);
    transport.onRequest("workspace/applyEdit", () => ({
      applied: false,
      failureReason: "read-only client"
    }));
    return transport;
  }

  /** Alive and initialized; a server that died since is started afresh by the next call. */
  async connect(timeoutMs = LSP_REQUEST_PRIOR_MS): Promise<void> {
    if (this.reaping) await this.reaping;
    if (this.initialized && !this.transport.isClosed) return;
    this.connecting ??= this.start(timeoutMs).finally(() => {
      this.connecting = null;
    });
    await this.connecting;
  }

  private async start(timeoutMs: number): Promise<void> {
    if (Date.now() < this.retryAfter) throw new Error("LSP server failed to start recently");
    if (this.transport.isClosed) this.transport = this.createTransport();
    this.resetDocumentState();
    const startedAt = performance.now();
    try {
      await this.initializeServer(timeoutMs);
      recordDuration(this.startClass, performance.now() - startedAt, "ok");
      this.idle.start();
    } catch (error) {
      // A half-started server must not outlive the failed attempt: the next
      // attempt spawns its own and sends its own `initialize`.
      this.transport.kill();
      this.retryAfter = Date.now() + START_RETRY_COOLDOWN_MS;
      throw error;
    }
  }

  private async initializeServer(timeoutMs: number): Promise<void> {
    this.transport.spawn({
      command: this.server.commandPath,
      args: this.server.config.args ?? [],
      cwd: this.server.workspaceRoot,
      sandboxWorkspace: this.server.workspaceRoot,
      extraReadOnlyPaths: serverReadOnlyPaths(this.server.commandPath)
    });

    const rootUri = toFileUri(this.server.workspaceRoot);
    await this.transport.request(
      "initialize",
      {
        processId: process.pid,
        rootUri,
        capabilities: {
          window: { workDoneProgress: true },
          textDocument: {
            synchronization: { didOpen: true, didChange: true, didClose: true, didSave: true },
            publishDiagnostics: { versionSupport: true },
            definition: {},
            references: {},
            rename: {},
            hover: { contentFormat: ["markdown", "plaintext"] }
          }
        },
        workspaceFolders: [{ uri: rootUri, name: path.basename(this.server.workspaceRoot) }],
        ...(this.server.config.initOptions
          ? { initializationOptions: this.server.config.initOptions }
          : {})
      },
      timeoutMs
    );
    this.transport.notify("initialized");
    this.initialized = true;
  }

  /** The server reports unfinished work (still loading or indexing the project). */
  get isBusy(): boolean {
    return this.workDone.size > 0;
  }

  private resetDocumentState(): void {
    this.initialized = false;
    this.workDone.clear();
    this.settled = false;
    this.documents.reset();
  }

  /** Bring the server's copy of `absPath` to `text` (see `SyncedDocuments.sync`). */
  async openDocument(
    absPath: string,
    text: string,
    timeoutMs = LSP_REQUEST_PRIOR_MS
  ): Promise<DocumentSync> {
    return this.idle.track(async () => {
      await this.connect(timeoutMs);
      return this.documents.sync(absPath, text);
    });
  }

  /**
   * Every request whose answer carries positions starts here: the server
   * answers for open documents from its own copy, which other writers of the
   * file (shell, editor, git) never update.
   */
  private async connectWithCurrentDocuments(timeoutMs: number): Promise<void> {
    await this.connect(timeoutMs);
    await this.documents.refreshFromDisk();
  }

  /**
   * Diagnostics the server published for exactly this text. `fresh: false`
   * means it did not answer within the wait (cold, slow, crashed): the list is
   * then empty — an older answer describes other text and must not be reported
   * (or compared) as if it were this one's.
   */
  async collectFreshDiagnostics(
    absPath: string,
    text: string,
    timeoutMs = LSP_REQUEST_PRIOR_MS
  ): Promise<{ diagnostics: Diagnostic[]; fresh: boolean }> {
    return this.idle.track(async () => {
      try {
        const sync = await this.openDocument(absPath, text, timeoutMs);
        const since = this.documents.seqOf(sync.uri);
        const normalizedUri = fromFileUri(sync.uri);
        const isFresh = () => this.ledger.hasPublishSince(normalizedUri, since, sync.version);
        if (!isFresh()) {
          const waitBudget = Math.max(250, Math.min(timeoutMs, 3_500));
          await new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
              this.ledger.offWaiter(normalizedUri, onPublish);
              resolve();
            }, waitBudget);
            const onPublish = (publishedUri: string): void => {
              if (publishedUri !== normalizedUri) return;
              if (!isFresh()) {
                this.ledger.onWaiter(normalizedUri, onPublish);
                return;
              }
              clearTimeout(timer);
              this.ledger.offWaiter(normalizedUri, onPublish);
              resolve();
            };
            this.ledger.onWaiter(normalizedUri, onPublish);
          });
        }
        // Another call may have moved the document on while this one waited.
        return isFresh() && this.documents.holds(sync.uri, text)
          ? { diagnostics: this.ledger.getForUri(normalizedUri), fresh: true }
          : { diagnostics: [], fresh: false };
      } catch {
        return { diagnostics: [], fresh: false };
      }
    });
  }

  async getDefinition(
    absPath: string,
    line: number,
    column: number,
    timeoutMs = LSP_REQUEST_PRIOR_MS
  ): Promise<LspLocation[]> {
    return this.idle.track(async () => {
      try {
        await this.connectWithCurrentDocuments(timeoutMs);
        const result = await this.transport.request(
          "textDocument/definition",
          {
            textDocument: { uri: toFileUri(absPath) },
            position: { line: line - 1, character: column - 1 }
          },
          timeoutMs
        );
        return mapLocations(result);
      } catch (error) {
        noteSuppressedError("client.getDefinition", error, "probe");
        return [];
      }
    });
  }

  async getReferences(
    absPath: string,
    line: number,
    column: number,
    timeoutMs = LSP_REQUEST_PRIOR_MS
  ): Promise<LspLocation[]> {
    return this.idle.track(async () => {
      try {
        await this.connectWithCurrentDocuments(timeoutMs);
        const result = await this.transport.request(
          "textDocument/references",
          {
            textDocument: { uri: toFileUri(absPath) },
            position: { line: line - 1, character: column - 1 },
            context: { includeDeclaration: true }
          },
          timeoutMs
        );
        return mapLocations(result);
      } catch (error) {
        noteSuppressedError("client.getReferences", error, "probe");
        return [];
      }
    });
  }

  /** `textDocument/hover` as plain text (markdown kept). Empty string when the server has nothing. */
  async getHover(
    absPath: string,
    line: number,
    column: number,
    timeoutMs = LSP_REQUEST_PRIOR_MS
  ): Promise<string> {
    return this.idle.track(async () => {
      try {
        await this.connectWithCurrentDocuments(timeoutMs);
        const result = (await this.transport.request(
          "textDocument/hover",
          {
            textDocument: { uri: toFileUri(absPath) },
            position: { line: line - 1, character: column - 1 }
          },
          timeoutMs
        )) as { contents?: unknown } | null;
        return hoverContentsToText(result?.contents);
      } catch (error) {
        noteSuppressedError("client.getHover", error, "probe");
        return "";
      }
    });
  }

  async rename(
    absPath: string,
    line: number,
    column: number,
    newName: string,
    timeoutMs = LSP_REQUEST_PRIOR_MS
  ): Promise<AnsweredRename> {
    return this.idle.track(async () => {
      let result: unknown;
      let heldTexts = new Map<string, string>();
      try {
        await this.connectWithCurrentDocuments(timeoutMs);
        const ask = (): Promise<unknown> => {
          // Taken as the request goes out: a later sync does not change this answer.
          heldTexts = this.documents.snapshot();
          return this.transport.request(
            "textDocument/rename",
            {
              textDocument: { uri: toFileUri(absPath) },
              position: { line: line - 1, character: column - 1 },
              newName
            },
            timeoutMs
          );
        };
        result = await ask();
        if (await this.openEditedDocuments(result)) result = await ask();
      } catch (error) {
        noteSuppressedError("client.rename", error, "probe");
        return {
          status: "refused",
          message: `The language server did not rename this symbol: ${unknownErrorMessage(error)}`
        };
      }
      return withAnsweredTexts(workspaceEditToRenameResult(result), heldTexts);
    });
  }

  /**
   * A server may answer for a file it was never sent from its own, older read
   * of it. Sending those files and asking again makes the positions fit what is
   * on disk. False when there is nothing to send, or too much to hold open.
   */
  private async openEditedDocuments(answer: unknown): Promise<boolean> {
    const parsed = workspaceEditToRenameResult(answer);
    if (parsed.status === "refused") return false;
    const held = this.documents.snapshot();
    const unheld = [...new Set(parsed.edits.map((edit) => path.resolve(edit.filePath)))].filter(
      (filePath) => !held.has(filePath)
    );
    if (unheld.length === 0 || unheld.length > MAX_SYNCED_DOCUMENTS) return false;
    for (const filePath of unheld) {
      try {
        this.documents.sync(filePath, await readDecodedText(filePath));
      } catch (error) {
        // The write check refuses a file whose text cannot be read.
        noteSuppressedError("client.openEditedDocuments", error, "probe");
      }
    }
    return true;
  }

  async shutdown(): Promise<void> {
    this.idle.cancel();
    try {
      await this.transport.shutdown();
    } catch (error) {
      // A server that already died has nothing left to shut down.
      console.warn("[lsp] shutdown failed:", unknownErrorMessage(error));
    } finally {
      this.resetDocumentState();
    }
  }
}
