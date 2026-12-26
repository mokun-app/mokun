/**
 * DevTools observability for the browser pane's active tab: the console /
 * exception / browser-log entries and the network requests of the page the
 * agent drives, collected live over CDP and read back through the `browser`
 * tool (`console`, `network`) and the pane. One collector serves one tab for
 * that tab's whole life, background tabs included, so a tab switch loses
 * nothing: it binds the page's CDP session and, for each frame that lives in
 * another process (which the page's session does not report), a session of
 * its own, all into the same buffers. Entries of a subframe name its origin.
 *
 * The collector is a bounded in-memory ring — DevTools keeps history, this
 * keeps the recent window — and never stores request headers (they carry
 * `Authorization` / `Cookie`). URLs keep their shape but sensitive query
 * values are redacted, because the pane's URLs routinely carry tokens.
 * */

import type { CDPSession } from "playwright";
import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecord } from "../../utils/unknown-record.js";
import { FrameOrigins } from "./browser-pane-frame-origin.js";
import {
  consoleEntryFromEvent,
  exceptionEntryFromEvent,
  logEntryFromEvent,
  type BrowserPaneLogEntry,
  type BrowserPaneNetworkEntry
} from "./browser-pane-log-entries.js";
import { capBrowserPaneUrl } from "./browser-pane-url-redaction.js";

/**
 * Most recent entries kept per buffer (a ring, oldest dropped first).
 * @provenance cap
 */
export const BROWSER_PANE_CONSOLE_CAP = 200;
export const BROWSER_PANE_NETWORK_CAP = 300; // @provenance cap
/** Newest entries a read returns when the caller names no `max`; the ring may hold more. */
export const BROWSER_PANE_READ_DEFAULT = 50;
/**
 * Uncaught exceptions a collector keeps for {@link BrowserPaneDiagnostics.exceptionsSince}.
 * @provenance cap
 */
const EXCEPTION_KEEP = 20;
/**
 * Longest first-line message of a page error handed to the agent, in characters.
 * @provenance cap
 */
const PAGE_ERROR_LINE_MAX = 240;

/** One CDP session feeding the collector; `id` keeps request ids of different sessions apart. */
interface EventSource {
  id: number;
  frameOfContext: (contextId: unknown) => string | undefined;
  frameOfFrame: (frameId: unknown) => string | undefined;
}

const named = <T extends object>(entry: T, frame: string | undefined): T =>
  frame ? { ...entry, frame } : entry;

/**
 * A tab's console / network collector over the CDP sessions of its frames.
 * Events are appended (or paired) live in arrival order; `detach` (a tab
 * close) drops the listeners and the buffers together.
 */
export class BrowserPaneDiagnostics {
  private readonly bindings = new Map<CDPSession, () => void>();
  private sourceCount = 0;
  private readonly consoleEntries: BrowserPaneLogEntry[] = [];
  private readonly network = new Map<string, BrowserPaneNetworkEntry>();
  /** Request start (seconds, CDP domain) by request key, for durations. */
  private readonly networkStarts = new Map<string, number>();
  /** Uncaught exceptions seen since the collector began, never reset by the ring. */
  private exceptionTotal = 0;
  /** Bumps on every change of what a read returns (a new entry, a response filling one in, a wipe). */
  private changes = 0;
  /** Stable row numbers: an entry keeps its number while the ring slides past it. */
  private readonly rowNumbers = new WeakMap<object, number>();
  private rowsNumbered = 0;
  private readonly recentExceptions: Array<{ seq: number; text: string }> = [];

  constructor(private readonly onChange?: () => void) {}

  /** Bind to the page's CDP session: subscribe to the runtime / log / network domains. */
  async attach(cdp: CDPSession): Promise<void> {
    this.detach();
    const origins = new FrameOrigins();
    const unwatch = origins.watch(cdp);
    await this.bind(
      cdp,
      {
        id: this.sourceCount++,
        frameOfContext: (id) => origins.ofContext(id),
        frameOfFrame: (id) => origins.ofFrame(id)
      },
      unwatch
    );
  }

  /** Bind the session of a frame in another process; every event it reports is that frame's, named by `origin`. */
  async attachFrame(cdp: CDPSession, origin: () => string | undefined): Promise<void> {
    await this.bind(cdp, {
      id: this.sourceCount++,
      frameOfContext: origin,
      frameOfFrame: origin
    });
  }

  /** Stop listening to a frame's session and let go of it; its entries stay. */
  detachFrame(cdp: CDPSession): void {
    this.unbind(cdp);
    void cdp.detach().catch((error: unknown) => {
      noteSuppressedError("browser-pane-diagnostics.detach-frame", error, "probe");
    });
  }

  /** Drop listeners and buffered entries. */
  detach(): void {
    for (const cdp of [...this.bindings.keys()]) this.unbind(cdp);
    this.consoleEntries.length = 0;
    this.network.clear();
    this.networkStarts.clear();
    this.touch();
  }

  /**
   * {@link detach}, and let go of every CDP session this collector was handed.
   * Not awaited: a crashed or closing target never answers the detach.
   */
  release(): void {
    const sessions = [...this.bindings.keys()];
    this.detach();
    for (const cdp of sessions) {
      void cdp.detach().catch((error: unknown) => {
        noteSuppressedError("browser-pane-diagnostics.release", error, "probe");
      });
    }
  }

  /** Marks "now" for {@link exceptionsSince}. */
  get exceptionCount(): number {
    return this.exceptionTotal;
  }

  /** The uncaught exceptions after `mark`: how many, and the first one's message line. */
  exceptionsSince(mark: number): { count: number; first: string } | undefined {
    const count = this.exceptionTotal - mark;
    if (count <= 0) return undefined;
    const first = this.recentExceptions.find((entry) => entry.seq > mark)?.text ?? "";
    return { count, first };
  }

  console(): BrowserPaneLogEntry[] {
    return [...this.consoleEntries];
  }

  /** What a read returns changed this often since the collector began; equal values mean nothing changed. */
  get revision(): number {
    return this.changes;
  }

  /** The number of `entry` (stable while it stays in the ring); 0 for an entry this collector does not hold. */
  rowNumber(entry: BrowserPaneLogEntry | BrowserPaneNetworkEntry): number {
    return this.rowNumbers.get(entry) ?? 0;
  }

  networkLog(): BrowserPaneNetworkEntry[] {
    return [...this.network.values()];
  }

  private async bind(cdp: CDPSession, source: EventSource, onUnbind?: () => void): Promise<void> {
    const key = (event: Record<string, unknown>): string | undefined =>
      typeof event.requestId === "string" ? `${source.id}:${event.requestId}` : undefined;
    const handlers: Array<[string, (event: unknown) => void]> = [
      [
        "Runtime.consoleAPICalled",
        (event) => {
          const record = asRecord(event) ?? {};
          this.pushConsole(
            named(consoleEntryFromEvent(record), source.frameOfContext(record.executionContextId))
          );
        }
      ],
      [
        "Runtime.exceptionThrown",
        (event) => {
          const details = asRecord(asRecord(event)?.exceptionDetails);
          this.pushConsole(
            named(
              exceptionEntryFromEvent(asRecord(event) ?? {}),
              source.frameOfContext(details?.executionContextId)
            )
          );
        }
      ],
      [
        "Log.entryAdded",
        (event) => {
          const entry = logEntryFromEvent(asRecord(event) ?? {});
          if (entry) this.pushConsole(named(entry, source.frameOfFrame(undefined)));
        }
      ],
      ["Network.requestWillBeSent", (event) => this.onRequest(key, source, asRecord(event) ?? {})],
      ["Network.responseReceived", (event) => this.onResponse(key, asRecord(event) ?? {})],
      ["Network.loadingFinished", (event) => this.onFinished(key, asRecord(event) ?? {})],
      ["Network.loadingFailed", (event) => this.onFailed(key, asRecord(event) ?? {})]
    ];
    for (const [name, handler] of handlers) cdp.on(name as never, handler as never);
    this.bindings.set(cdp, () => {
      for (const [name, handler] of handlers) cdp.off(name as never, handler as never);
      onUnbind?.();
    });
    await this.enableDomains(cdp);
  }

  private unbind(cdp: CDPSession): void {
    this.bindings.get(cdp)?.();
    this.bindings.delete(cdp);
  }

  private onRequest(
    key: (event: Record<string, unknown>) => string | undefined,
    source: EventSource,
    record: Record<string, unknown>
  ): void {
    const requestKey = key(record);
    const request = asRecord(record.request);
    const rawUrl = request && typeof request.url === "string" ? request.url : "";
    if (!requestKey || !rawUrl) return;
    const method =
      request && typeof request.method === "string" && request.method ? request.method : "GET";
    const entry: BrowserPaneNetworkEntry = named(
      { method, url: capBrowserPaneUrl(rawUrl), at: Date.now() },
      source.frameOfFrame(record.frameId)
    );
    if (typeof record.type === "string" && record.type) entry.type = record.type;
    // A redirect reuses the requestId: the last hop replaces the earlier one.
    this.network.delete(requestKey);
    this.number(entry);
    this.network.set(requestKey, entry);
    if (typeof record.timestamp === "number") this.networkStarts.set(requestKey, record.timestamp);
    this.trimNetwork();
    this.touch();
  }

  private onResponse(
    key: (event: Record<string, unknown>) => string | undefined,
    record: Record<string, unknown>
  ): void {
    const entry = this.networkFor(key, record);
    if (!entry) return;
    const response = asRecord(record.response);
    if (response && typeof response.status === "number") {
      entry.status = response.status;
      entry.ok = response.status < 400;
    }
    if (response && typeof response.mimeType === "string" && response.mimeType) {
      entry.mimeType = response.mimeType;
    }
    this.touch();
  }

  private onFinished(
    key: (event: Record<string, unknown>) => string | undefined,
    record: Record<string, unknown>
  ): void {
    const entry = this.networkFor(key, record);
    if (!entry) return;
    const requestKey = key(record) ?? "";
    const started = this.networkStarts.get(requestKey);
    if (started !== undefined && typeof record.timestamp === "number") {
      entry.durationMs = Math.max(0, Math.round((record.timestamp - started) * 1_000));
    }
    this.networkStarts.delete(requestKey);
    this.touch();
  }

  private onFailed(
    key: (event: Record<string, unknown>) => string | undefined,
    record: Record<string, unknown>
  ): void {
    const entry = this.networkFor(key, record);
    if (!entry) return;
    entry.failed =
      typeof record.errorText === "string" && record.errorText ? record.errorText : "failed";
    entry.ok = false;
    this.touch();
  }

  private async enableDomains(cdp: CDPSession): Promise<void> {
    const results = await Promise.allSettled([
      cdp.send("Runtime.enable"),
      cdp.send("Log.enable"),
      cdp.send("Network.enable")
    ]);
    for (const result of results) {
      if (result.status === "rejected") {
        noteSuppressedError("browser-pane-diagnostics.enable", result.reason, "probe");
      }
    }
  }

  private touch(): void {
    this.changes += 1;
    this.onChange?.();
  }

  private number(entry: object): void {
    this.rowsNumbered += 1;
    this.rowNumbers.set(entry, this.rowsNumbered);
  }

  private networkFor(
    key: (event: Record<string, unknown>) => string | undefined,
    event: Record<string, unknown>
  ): BrowserPaneNetworkEntry | undefined {
    const requestKey = key(event);
    return requestKey ? this.network.get(requestKey) : undefined;
  }

  private pushConsole(entry: BrowserPaneLogEntry): void {
    if (entry.kind === "exception") this.noteException(entry.text);
    this.number(entry);
    this.consoleEntries.push(entry);
    this.touch();
    if (this.consoleEntries.length > BROWSER_PANE_CONSOLE_CAP) {
      this.consoleEntries.splice(0, this.consoleEntries.length - BROWSER_PANE_CONSOLE_CAP);
    }
  }

  private noteException(text: string): void {
    this.exceptionTotal += 1;
    const line = text.split("\n", 1)[0] ?? "";
    this.recentExceptions.push({
      seq: this.exceptionTotal,
      text: truncate(line.trim(), PAGE_ERROR_LINE_MAX)
    });
    if (this.recentExceptions.length > EXCEPTION_KEEP) this.recentExceptions.shift();
  }

  private trimNetwork(): void {
    while (this.network.size > BROWSER_PANE_NETWORK_CAP) {
      const oldest = this.network.keys().next().value;
      if (oldest === undefined) return;
      this.network.delete(oldest);
      this.networkStarts.delete(oldest);
    }
  }
}
