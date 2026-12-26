/** The downloads the engine host runs for its clients, one set per models folder. */

import type { HubFetch } from "./hub-library.js";
import { ModelDownloads, type DownloadState } from "./model-downloads.js";

export class HostDownloads {
  /** By folder: a change of folder does not end what goes to the one before. */
  private readonly folders = new Map<string, ModelDownloads>();

  constructor(
    private readonly signedInFetch: HubFetch | undefined,
    private readonly tell: (downloads: DownloadState[]) => void
  ) {}

  of(dir: string): ModelDownloads {
    let downloads = this.folders.get(dir);
    if (!downloads) {
      const { signedInFetch } = this;
      const tell = () => this.tell(this.states());
      downloads = new ModelDownloads(dir, tell, { signedInFetch });
      this.folders.set(dir, downloads);
    }
    return downloads;
  }

  holderOf(id: string): ModelDownloads | undefined {
    return [...this.folders.values()].find((downloads) => downloads.has(id));
  }

  states(): DownloadState[] {
    return [...this.folders.values()].flatMap((downloads) => downloads.states());
  }

  close(): Promise<unknown>[] {
    return [...this.folders.values()].map((downloads) => downloads.close());
  }
}
