/** Who is told that a provider's catalog or its status changed. */

import { noteSuppressedError } from "../utils/unknown-error.js";
import type { ProviderCatalogStatusRow } from "./provider-catalog-status.js";

export class CatalogListeners {
  private readonly listeners = new Set<() => void>();
  private readonly liveListeners = new Set<(baseUrl: string) => void>();
  private lastSignature = "";

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onLiveListing(listener: (baseUrl: string) => void): () => void {
    this.liveListeners.add(listener);
    return () => this.liveListeners.delete(listener);
  }

  listedLive(baseUrl: string): void {
    for (const listener of this.liveListeners) {
      try {
        listener(baseUrl);
      } catch (error) {
        noteSuppressedError("model-catalog-listeners.live-listener", error, "best-effort");
      }
    }
  }

  /** Tells the change listeners only when the status rows differ from the last ones. */
  changed(rows: readonly ProviderCatalogStatusRow[]): void {
    const signature = JSON.stringify(rows);
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (error) {
        noteSuppressedError("model-catalog-listeners.listener", error, "best-effort");
      }
    }
  }
}
