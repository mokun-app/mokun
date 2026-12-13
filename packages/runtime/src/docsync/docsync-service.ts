import path from "node:path";

import {
  HttpDocFetcher,
  normalizeFetchResult,
  type DocFetcher,
  type PreviousPageMeta
} from "./doc-fetcher.js";
import { DocsIndexStore, type DocSearchHit } from "./docs-index-store.js";
import { detectTechStack } from "./stack-detector.js";
import { getDocSourcesForTech, listAllDocSources, loadUserDocSources } from "./source-registry.js";
import { DocSnapshotStore } from "./snapshot-store.js";
import type { DocSource, DocSyncStatus, TechVersion } from "./types.js";

export interface DocSyncServiceOptions {
  workspaceRoot: string;
  fetcher?: DocFetcher;
  freshnessTtlHours?: number;
}

export class DocSyncService {
  private readonly root: string;
  private readonly docsRootDir: string;
  private readonly fetcher: DocFetcher;
  private readonly snapshotStore: DocSnapshotStore;
  private readonly indexStore: DocsIndexStore;
  /** User-defined sources from .mokun/docs/sources.json — any library, not just built-ins. */
  private readonly userSources: DocSource[];

  constructor(options: DocSyncServiceOptions) {
    this.root = options.workspaceRoot;
    this.docsRootDir = path.join(options.workspaceRoot, ".mokun", "docs");
    this.fetcher = options.fetcher ?? new HttpDocFetcher();
    this.snapshotStore = new DocSnapshotStore({
      docsRootDir: this.docsRootDir,
      defaultFreshnessTtlHours: options.freshnessTtlHours ?? 24 * 7
    });
    this.indexStore = new DocsIndexStore(path.join(this.docsRootDir, "index.db"));
    this.userSources = loadUserDocSources(options.workspaceRoot);
  }

  async detect(): Promise<TechVersion[]> {
    return await detectTechStack(
      this.workspaceRoot(),
      listAllDocSources(this.userSources).map((source) => source.tech)
    );
  }

  async add(tech: string, version: string): Promise<void> {
    await this.snapshotStore.addTrackedTech({ tech, version });
  }

  async sync(input?: { tech?: string; version?: string }): Promise<{
    synced: Array<{ tech: string; version: string; pages: number }>;
  }> {
    const targets = await this.resolveTargets(input);
    const synced: Array<{ tech: string; version: string; pages: number }> = [];

    for (const target of targets) {
      const sources = getDocSourcesForTech(target.tech, this.userSources);
      if (sources.length === 0) {
        continue;
      }

      const fetchedPages = [];
      const unchangedSlugs: string[] = [];
      for (const source of sources) {
        // Conditional fetch: hand the fetcher last sync's hash/etag per slug
        // so unchanged pages skip download AND re-chunking entirely.
        const previous = new Map<string, PreviousPageMeta>();
        for (const page of [...source.pages.map((p) => p.slug), "llms-full"]) {
          const meta = this.indexStore.getPageMeta(target.tech, target.version, page);
          if (meta) previous.set(page, meta);
        }

        const result = normalizeFetchResult(
          await this.fetcher.fetchPages({
            source,
            tech: target.tech,
            version: target.version,
            previous
          })
        );
        fetchedPages.push(...result.pages);
        unchangedSlugs.push(...result.unchanged);
      }

      await this.snapshotStore.saveSnapshot({
        tech: target.tech,
        version: target.version,
        pages: fetchedPages
      });
      this.indexStore.upsertPages(fetchedPages);

      // Orphan cleanup: drop pages that are no longer produced by any source
      // (registry edits, llms-full takeover) so stale content cannot linger.
      const liveSlugs = [...fetchedPages.map((page) => page.slug), ...unchangedSlugs];
      if (liveSlugs.length > 0) {
        this.indexStore.deleteOrphanedPages(target.tech, target.version, liveSlugs);
      }

      synced.push({
        tech: target.tech,
        version: target.version,
        pages: fetchedPages.length
      });
    }

    return { synced };
  }

  async status(): Promise<DocSyncStatus> {
    return await this.snapshotStore.readStatus();
  }

  async retrieve(
    tech: string,
    version: string
  ): Promise<
    | {
        source: "local-exact" | "local-nearest";
        version: string;
        pages: Array<{ slug: string; content: string; url: string }>;
      }
    | {
        source: "live-required";
        reason: string;
      }
  > {
    const snapshot = await this.snapshotStore.getBestSnapshot(tech, version);
    if (snapshot) {
      const exact = snapshot.version === version;
      const pages = this.indexStore.searchByTechVersion(tech, snapshot.version);
      return {
        source: exact ? "local-exact" : "local-nearest",
        version: snapshot.version,
        pages
      };
    }

    return {
      source: "live-required",
      reason: `No local snapshot for ${tech}@${version}`
    };
  }

  search(
    query: string,
    options?: { tech?: string; version?: string; limit?: number }
  ): Promise<DocSearchHit[]> {
    return Promise.resolve(this.indexStore.search(query, options));
  }

  async prune(input?: {
    tech?: string;
    keepVersionsPerTech?: number;
  }): Promise<{ removed: number }> {
    const removedVersions = await this.snapshotStore.prune(
      input?.tech
        ? {
            tech: input.tech,
            keepVersionsPerTech: input?.keepVersionsPerTech ?? 2
          }
        : {
            keepVersionsPerTech: input?.keepVersionsPerTech ?? 2
          }
    );
    // Keep the SQLite index in lockstep with the filesystem snapshots.
    for (const entry of removedVersions) {
      this.indexStore.deleteVersion(entry.tech, entry.version);
    }
    return { removed: removedVersions.length };
  }

  close(): void {
    this.indexStore.close();
  }

  private workspaceRoot(): string {
    return this.root;
  }

  private async resolveTargets(input?: {
    tech?: string;
    version?: string;
  }): Promise<TechVersion[]> {
    if (input?.tech && input?.version) {
      return [{ tech: input.tech, version: input.version }];
    }

    const detected = await this.detect();
    if (detected.length > 0) {
      return detected;
    }

    return [];
  }
}
