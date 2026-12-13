import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { isPathInside } from "@mokun/core";

import type {
  DocRegistryLock,
  DocSnapshotMetadata,
  DocSyncStatus,
  FetchedDocPage,
  TechVersion
} from "./types.js";
import {
  compareVersions,
  isSafeDocSegment,
  nearestCompatibleVersion,
  normalizeVersion
} from "./version-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export interface DocSnapshotStoreOptions {
  docsRootDir: string;
  defaultFreshnessTtlHours: number;
}

export class DocSnapshotStore {
  private readonly options: DocSnapshotStoreOptions;

  constructor(options: DocSnapshotStoreOptions) {
    this.options = options;
  }

  /** `segments` joined under `root`; a result that is not strictly inside `root` throws. */
  private scoped(root: string, ...segments: string[]): string {
    const base = path.resolve(root);
    const target = path.resolve(base, ...segments);
    if (!isPathInside(base, target)) {
      throw new Error(`Doc snapshot path escapes its root: ${segments.join("/")}`);
    }
    return target;
  }

  async saveSnapshot(input: {
    tech: string;
    version: string;
    pages: FetchedDocPage[];
    freshnessTtlHours?: number;
  }): Promise<DocSnapshotMetadata> {
    const version = normalizeVersion(input.version);
    for (const name of [input.tech, ...input.pages.map((page) => page.slug)]) {
      if (!isSafeDocSegment(name)) throw new Error(`Unsafe doc snapshot name: ${name}`);
    }
    const snapshotDir = this.scoped(this.options.docsRootDir, input.tech, version);
    const pagesDir = this.scoped(snapshotDir, "pages");

    await mkdir(pagesDir, { recursive: true });

    const pageMetadata: DocSnapshotMetadata["pages"] = [];
    for (const page of input.pages) {
      const filePath = this.scoped(pagesDir, `${page.slug}.md`);
      await writeFile(filePath, page.content, "utf8");
      pageMetadata.push({
        slug: page.slug,
        filePath,
        url: page.url,
        trust: page.trust
      });
    }

    const metadata: DocSnapshotMetadata = {
      tech: input.tech,
      version,
      fetchedAt: Date.now(),
      freshnessTtlHours: input.freshnessTtlHours ?? this.options.defaultFreshnessTtlHours,
      pages: pageMetadata
    };

    await writeFile(
      path.join(snapshotDir, "metadata.json"),
      `${JSON.stringify(metadata, null, 2)}\n`,
      "utf8"
    );
    await this.updateRegistryLock({
      tech: input.tech,
      version,
      freshnessTtlHours: metadata.freshnessTtlHours
    });
    return metadata;
  }

  async readStatus(): Promise<DocSyncStatus> {
    const lock = await this.readRegistryLock();
    return {
      items: lock.entries.map((entry) => ({
        tech: entry.tech,
        version: entry.version,
        lastSyncedAt: entry.lastSyncedAt,
        freshnessTtlHours: entry.freshnessTtlHours,
        stale: Date.now() - entry.lastSyncedAt > entry.freshnessTtlHours * 60 * 60 * 1000
      }))
    };
  }

  async getBestSnapshot(tech: string, version: string): Promise<DocSnapshotMetadata | undefined> {
    const techDir = this.scoped(this.options.docsRootDir, tech);

    let versions: string[];
    try {
      versions = (await readdir(techDir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name);
    } catch (error) {
      noteSuppressedError("snapshot-store.getBestSnapshot", error, "probe");
      return undefined;
    }

    const normalizedVersion = normalizeVersion(version);
    let selected = versions.find((candidate) => normalizeVersion(candidate) === normalizedVersion);
    if (!selected) {
      selected = nearestCompatibleVersion(normalizedVersion, versions);
    }
    if (!selected) {
      return undefined;
    }

    const metadataPath = path.join(techDir, selected, "metadata.json");
    try {
      return JSON.parse(await readFile(metadataPath, "utf8")) as DocSnapshotMetadata;
    } catch (error) {
      noteSuppressedError("snapshot-store.getBestSnapshot-2", error, "probe");
      return undefined;
    }
  }

  async prune(input: {
    tech?: string;
    keepVersionsPerTech: number;
  }): Promise<Array<{ tech: string; version: string }>> {
    const removed: Array<{ tech: string; version: string }> = [];
    const techs = input.tech ? [input.tech] : await this.listTechs();

    for (const tech of techs) {
      const techDir = this.scoped(this.options.docsRootDir, tech);
      let versions: string[];
      try {
        versions = (await readdir(techDir, { withFileTypes: true }))
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort((left, right) => compareVersions(right, left));
      } catch (error) {
        noteSuppressedError("snapshot-store.prune", error, "probe");
        continue;
      }

      const removable = versions.slice(input.keepVersionsPerTech);
      for (const version of removable) {
        await rm(path.join(techDir, version), { recursive: true, force: true });
        removed.push({ tech, version });
      }
    }

    return removed;
  }

  async addTrackedTech(input: TechVersion): Promise<void> {
    await this.updateRegistryLock({
      tech: input.tech,
      version: normalizeVersion(input.version),
      freshnessTtlHours: this.options.defaultFreshnessTtlHours,
      touchOnly: true
    });
  }

  private async listTechs(): Promise<string[]> {
    try {
      return (await readdir(this.options.docsRootDir, { withFileTypes: true }))
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .filter((name) => name !== "pages");
    } catch (error) {
      noteSuppressedError("snapshot-store.listTechs", error, "probe");
      return [];
    }
  }

  private async readRegistryLock(): Promise<DocRegistryLock> {
    const lockPath = path.join(this.options.docsRootDir, "registry.lock.json");
    try {
      return JSON.parse(await readFile(lockPath, "utf8")) as DocRegistryLock;
    } catch {
      return {
        schemaVersion: "1.0.0",
        entries: []
      };
    }
  }

  private async updateRegistryLock(input: {
    tech: string;
    version: string;
    freshnessTtlHours: number;
    touchOnly?: boolean;
  }): Promise<void> {
    const lock = await this.readRegistryLock();

    const withoutCurrent = lock.entries.filter(
      (entry) =>
        !(
          entry.tech === input.tech &&
          normalizeVersion(entry.version) === normalizeVersion(input.version)
        )
    );

    withoutCurrent.push({
      tech: input.tech,
      version: normalizeVersion(input.version),
      lastSyncedAt: input.touchOnly ? Date.now() : Date.now(),
      freshnessTtlHours: input.freshnessTtlHours
    });

    const next: DocRegistryLock = {
      schemaVersion: "1.0.0",
      entries: withoutCurrent.sort((left, right) =>
        `${left.tech}@${left.version}`.localeCompare(`${right.tech}@${right.version}`)
      )
    };

    await mkdir(this.options.docsRootDir, { recursive: true });
    await writeFile(
      path.join(this.options.docsRootDir, "registry.lock.json"),
      `${JSON.stringify(next, null, 2)}\n`,
      "utf8"
    );
  }
}
