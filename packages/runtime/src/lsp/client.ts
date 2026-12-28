import { serverReadOnlyPaths } from "./server-paths.js";
import { JsonRpcStdioTransport, LSP_REQUEST_PRIOR_MS } from "./jsonrpc-stdio.js";
import { DiagnosticsLedger } from "./diagnostics-ledger.js";
import { SyncedDocuments, toFileUri, fromFileUri, type DocumentSync } from "./synced-documents.js";
import type { DetectedServer, Diagnostic, LspLocation } from "../contracts/lsp-types.js";
import {
  hoverContentsToText,
  mapLocations,
  withAnsweredTexts,
  workspaceEditTexts,
  workspaceEditToRenameResult,
  type AnsweredEdits,
  type AnsweredRename
} from "./protocol-results.js";
import { createServerTransport, initializeParams, mapDiagnostics } from "./server-transport.js";
import { requestWorkspaceEdit } from "./workspace-edit-request.js";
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

/** What of the server's `initialize` answer decides which requests it gets. */
interface ServerCapabilities {
  workspace?: { fileOperations?: { willRename?: unknown; didRename?: unknown } };
}

export class LspClient {
  readonly ledger = new DiagnosticsLedger();
  private transport: JsonRpcStdioTransport;
  private initialized = false;
  private capabilities: ServerCapabilities = {};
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
    return createServerTransport(this.server, this.ledger, this.workDone, () => {
      this.settled = false;
    });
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

    const answer = await this.transport.request(
      "initialize",
      initializeParams(this.server),
      timeoutMs
    );
    this.capabilities =
      (answer as { capabilities?: ServerCapabilities } | null)?.capabilities ?? {};
    this.transport.notify("initialized", {});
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

  /** Asks a server that never publishes on its own, and records the answer as its publish. */
  private async pullDiagnostics(sync: DocumentSync, timeoutMs: number): Promise<void> {
    const answer = (await this.transport.request(
      "textDocument/diagnostic",
      { textDocument: { uri: sync.uri } },
      timeoutMs
    )) as { items?: Array<Record<string, unknown>> } | null;
    if (!Array.isArray(answer?.items)) return;
    this.ledger.publish(sync.uri, mapDiagnostics(sync.uri, answer.items), sync.version);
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
        if (this.server.config.pullsDiagnostics) await this.pullDiagnostics(sync, timeoutMs);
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
      try {
        await this.connectWithCurrentDocuments(timeoutMs);
        const { answer, heldTexts } = await requestWorkspaceEdit(this.documents, () =>
          this.transport.request(
            "textDocument/rename",
            {
              textDocument: { uri: toFileUri(absPath) },
              position: { line: line - 1, character: column - 1 },
              newName
            },
            timeoutMs
          )
        );
        const result = workspaceEditToRenameResult(answer);
        if (result.status === "refused") return result;
        return { status: "edits", ...(await withAnsweredTexts(result.edits, heldTexts)) };
      } catch (error) {
        noteSuppressedError("client.rename", error, "probe");
        return {
          status: "refused",
          message: `The language server did not rename this symbol: ${unknownErrorMessage(error)}`
        };
      }
    });
  }

  /**
   * The edits other files need when a file or folder moves (imports,
   * re-exports), asked before the move. `null` when the server does not offer
   * them; rejects when it did not answer.
   */
  async editsForMove(
    fromAbs: string,
    toAbs: string,
    timeoutMs = LSP_REQUEST_PRIOR_MS
  ): Promise<AnsweredEdits | null> {
    return this.idle.track(async () => {
      await this.connectWithCurrentDocuments(timeoutMs);
      if (!this.capabilities.workspace?.fileOperations?.willRename) return null;
      const files = [{ oldUri: toFileUri(fromAbs), newUri: toFileUri(toAbs) }];
      const { answer, heldTexts } = await requestWorkspaceEdit(this.documents, () =>
        this.transport.request("workspace/willRenameFiles", { files }, timeoutMs)
      );
      const { edits, fileOperation } = workspaceEditTexts(answer);
      if (fileOperation) {
        throw new Error(`the server also needs a file operation (${fileOperation})`);
      }
      return withAnsweredTexts(edits, heldTexts);
    });
  }

  /** Tells the server a move happened, so later answers use the new path. */
  async announceMove(fromAbs: string, toAbs: string): Promise<void> {
    await this.documents.refreshFromDisk();
    if (!this.capabilities.workspace?.fileOperations?.didRename) return;
    this.transport.notify("workspace/didRenameFiles", {
      files: [{ oldUri: toFileUri(fromAbs), newUri: toFileUri(toAbs) }]
    });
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
