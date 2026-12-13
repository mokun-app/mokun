import { DocSyncService } from "./docsync-service.js";
import type { DocSyncStatusItem, TechVersion } from "./types.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export type DocSyncState = "idle" | "detecting" | "syncing" | "searching" | "ready" | "error";

export interface DocSyncControllerState {
  state: DocSyncState;
  enabled: boolean;
  detectedStack: TechVersion[];
  statusItems: DocSyncStatusItem[];
  syncResult: Array<{ tech: string; version: string; pages: number }> | null;
  searchQuery: string;
  searchResults: Array<{ slug: string; content: string; url: string }>;
  errorMessage: string | null;
}

export class DocSyncController {
  public state: DocSyncControllerState;
  public service: DocSyncService | null = null;
  private listeners = new Set<(state: DocSyncControllerState) => void>();
  private workspaceRoot: string;

  constructor(options: { workspaceRoot: string; enabled: boolean; preferredTech?: string }) {
    this.workspaceRoot = options.workspaceRoot;
    this.state = {
      state: "idle",
      enabled: options.enabled,
      detectedStack: [],
      statusItems: [],
      syncResult: null,
      searchQuery: "",
      searchResults: [],
      errorMessage: null
    };
  }

  private notify() {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private setState(patch: Partial<DocSyncControllerState>) {
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  public subscribe(listener: (state: DocSyncControllerState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  public async init(): Promise<void> {
    try {
      this.service = new DocSyncService({
        workspaceRoot: this.workspaceRoot
      });
      await this.detect();
      if (this.state.enabled) {
        await this.sync();
      }
    } catch (err: unknown) {
      this.setState({ state: "error", errorMessage: unknownErrorMessage(err) });
    }
  }

  public toggleEnabled(enabled: boolean): void {
    this.setState({ enabled });
    if (enabled && this.state.state === "idle") {
      void this.sync();
    }
  }

  public async detect(): Promise<void> {
    if (!this.service) return;
    this.setState({ state: "detecting" });
    try {
      const stack = await this.service.detect();
      this.setState({ state: "ready", detectedStack: stack });
    } catch (err: unknown) {
      this.setState({ state: "error", errorMessage: unknownErrorMessage(err) });
    }
  }

  public async sync(input?: { tech?: string; version?: string }): Promise<void> {
    if (!this.service) return;
    this.setState({ state: "syncing" });
    try {
      const results = await this.service.sync(input);
      this.setState({
        state: "ready",
        syncResult: results.synced.map((r) => ({
          tech: r.tech,
          version: r.version,
          pages: r.pages
        }))
      });
    } catch (err: unknown) {
      this.setState({ state: "error", errorMessage: unknownErrorMessage(err) });
    }
  }

  public async search(query: string, tech?: string, version?: string): Promise<void> {
    if (!this.service) return;
    this.setState({ state: "searching", searchQuery: query });
    try {
      const results = await this.service.search(query, {
        ...(tech ? { tech } : {}),
        ...(version ? { version } : {})
      });
      this.setState({
        state: "ready",
        searchResults: results.map((r) => ({
          slug: r.slug,
          content: r.content,
          url: r.url
        }))
      });
    } catch (err: unknown) {
      this.setState({ state: "error", errorMessage: unknownErrorMessage(err) });
    }
  }

  public setStatusItems(items: DocSyncStatusItem[]): void {
    this.setState({ statusItems: items });
  }

  public clearError(): void {
    this.setState({ state: "ready", errorMessage: null });
  }

  public close(): void {
    this.service?.close();
  }
}
