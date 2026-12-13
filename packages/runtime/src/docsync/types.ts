export interface TechVersion {
  tech: string;
  version: string;
}

export interface DocSource {
  id: string;
  tech: string;
  baseUrl: string;
  pages: Array<{ slug: string; path: string; required: boolean }>;
  trust: "official" | "third_party";
  /** Optional explicit llms-full.txt path; auto-probed at /llms-full.txt when unset. */
  llmsFullPath?: string;
  termsUrl?: string;
  license?: string;
}

export interface FetchedDocPage {
  sourceId: string;
  /** sha256 of content — enables cheap unchanged-detection between syncs. */
  contentHash?: string;
  /** HTTP ETag from the source, sent back as If-None-Match on re-fetch. */
  etag?: string;
  tech: string;
  version: string;
  slug: string;
  url: string;
  content: string;
  fetchedAt: number;
  trust: "official" | "third_party";
}

export interface DocSnapshotMetadata {
  tech: string;
  version: string;
  fetchedAt: number;
  freshnessTtlHours: number;
  pages: Array<{
    slug: string;
    filePath: string;
    url: string;
    trust: "official" | "third_party";
  }>;
}

export interface DocRegistryEntry {
  tech: string;
  version: string;
  lastSyncedAt: number;
  freshnessTtlHours: number;
}

export interface DocRegistryLock {
  schemaVersion: "1.0.0";
  entries: DocRegistryEntry[];
}

export interface DocSyncStatusItem {
  tech: string;
  version: string;
  lastSyncedAt: number;
  stale: boolean;
  freshnessTtlHours: number;
}

export interface DocSyncStatus {
  items: DocSyncStatusItem[];
}
