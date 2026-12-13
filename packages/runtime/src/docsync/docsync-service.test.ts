import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { DocSyncService } from "./docsync-service.js";
import type { DocFetcher } from "./doc-fetcher.js";
import { makeTempDir } from "@mokun/core/test-support";

class FakeDocFetcher implements DocFetcher {
  async fetchPages(input: {
    source: {
      id: string;
      trust: "official" | "third_party";
      pages: Array<{ slug: string; path: string }>;
    };
    tech: string;
    version: string;
  }) {
    return input.source.pages.map((page) => ({
      sourceId: input.source.id,
      tech: input.tech,
      version: input.version,
      slug: page.slug,
      url: `https://example.test${page.path}`,
      content: `# ${input.tech} ${input.version} ${page.slug}`,
      fetchedAt: Date.now(),
      trust: input.source.trust
    }));
  }
}

describe("DocSyncService", () => {
  it("syncs detected stack and returns status", async () => {
    const workspaceRoot = await makeTempDir("mokun-docsync-service-");
    await writeFile(
      path.join(workspaceRoot, "package.json"),
      JSON.stringify({
        dependencies: {
          react: "19.1.0"
        }
      }),
      "utf8"
    );

    const service = new DocSyncService({
      workspaceRoot,
      fetcher: new FakeDocFetcher(),
      freshnessTtlHours: 24
    });

    const syncResult = await service.sync();
    expect(syncResult.synced.length).toBeGreaterThan(0);

    const status = await service.status();
    expect(status.items.some((item) => item.tech === "react")).toBe(true);

    const retrieval = await service.retrieve("react", "19.1.0");
    expect(retrieval.source).toBe("local-exact");

    service.close();
  });

  it("supports add and prune workflow", async () => {
    const workspaceRoot = await makeTempDir("mokun-docsync-service-");
    await writeFile(path.join(workspaceRoot, "package.json"), JSON.stringify({}), "utf8");

    const service = new DocSyncService({
      workspaceRoot,
      fetcher: new FakeDocFetcher(),
      freshnessTtlHours: 24
    });

    await service.add("react", "19.0.0");
    await service.sync({ tech: "react", version: "19.0.0" });
    await service.sync({ tech: "react", version: "19.1.0" });

    const prune = await service.prune({ tech: "react", keepVersionsPerTech: 1 });
    expect(prune.removed).toBeGreaterThanOrEqual(1);

    service.close();
  });
});
