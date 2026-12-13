import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { DocSnapshotStore } from "./snapshot-store.js";
import type { FetchedDocPage } from "./types.js";

function page(slug: string): FetchedDocPage {
  return {
    sourceId: "test",
    tech: "react",
    version: "19.1.0",
    slug,
    url: `https://docs.example/${slug}`,
    content: `# ${slug}\nBody of ${slug}.`,
    fetchedAt: Date.now(),
    trust: "third_party"
  };
}

async function newStore(): Promise<{ store: DocSnapshotStore; workspace: string; root: string }> {
  const workspace = await makeTempDir("mokun-docsync-store-");
  const root = path.join(workspace, "docs");
  return {
    store: new DocSnapshotStore({ docsRootDir: root, defaultFreshnessTtlHours: 24 }),
    workspace,
    root
  };
}

describe("DocSnapshotStore path containment", () => {
  it("writes valid slugs under the snapshot folder", async () => {
    const { store, root } = await newStore();
    const meta = await store.saveSnapshot({
      tech: "react",
      version: "v19.1.0",
      pages: [page("reference"), page("release-notes.2")]
    });
    const expected = path.join(root, "react", "19.1.0", "pages", "reference.md");
    expect(meta.pages[0]!.filePath).toBe(expected);
    expect(await readFile(expected, "utf8")).toContain("Body of reference");
  });

  it.each(["../../../../escaped", "..", "a/b", "/abs/path", ".hidden", ""])(
    "refuses slug %j before writing anything",
    async (slug) => {
      const { store, workspace, root } = await newStore();
      await expect(
        store.saveSnapshot({ tech: "react", version: "19.1.0", pages: [page("ok"), page(slug)] })
      ).rejects.toThrow(/Unsafe doc snapshot name/);
      expect(existsSync(path.join(workspace, "escaped.md"))).toBe(false);
      expect(existsSync(path.join(root, "react"))).toBe(false);
    }
  );

  it.each(["../outside", "..", "a/b", ""])("refuses tech %j", async (tech) => {
    const { store, workspace } = await newStore();
    await expect(
      store.saveSnapshot({ tech, version: "1.0.0", pages: [page("ok")] })
    ).rejects.toThrow();
    expect(existsSync(path.join(workspace, "outside"))).toBe(false);
  });

  it("normalizes a traversal-shaped version to digits and dots", async () => {
    const { store, root } = await newStore();
    const meta = await store.saveSnapshot({
      tech: "react",
      version: "1.0../../../x",
      pages: [page("ok")]
    });
    expect(meta.version).toBe("1.0.0");
    expect(meta.pages[0]!.filePath.startsWith(path.join(root, "react", "1.0.0"))).toBe(true);
  });

  it("refuses to read or prune outside the root", async () => {
    const { store } = await newStore();
    await expect(store.getBestSnapshot("../..", "1.0.0")).rejects.toThrow(/escapes/);
    await expect(store.prune({ tech: "../..", keepVersionsPerTech: 0 })).rejects.toThrow(/escapes/);
  });
});
