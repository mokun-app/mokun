import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { DocSyncService } from "../docsync/docsync-service.js";
import type { DocFetcher } from "../docsync/doc-fetcher.js";
import { buildMultimodalPayload } from "../image/image-payload-builder.js";
import { DEFAULT_IMAGE_BUDGET_POLICY } from "../image/types.js";
import { ImageIngestionService } from "../image/image-ingestion-service.js";
import { McpAutoOnboardingService } from "../mcp/auto-onboarding-service.js";
import { ModelSelectionStore } from "../models/model-selection-store.js";
import { makeTempDir } from "@mokun/core/test-support";

const ONE_PIXEL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO0L1gAAAABJRU5ErkJggg==";

class SmokeDocFetcher implements DocFetcher {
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
      url: `https://smoke.local${page.path}`,
      content: `# smoke ${input.tech} ${input.version} ${page.slug}`,
      fetchedAt: Date.now(),
      trust: input.source.trust
    }));
  }
}

describe("system smoke", () => {
  it("executes core platform flows end-to-end", async () => {
    const root = await makeTempDir("mokun-system-smoke-");
    await mkdir(path.join(root, ".mokun", "mcp.d"), { recursive: true });
    await writeFile(
      path.join(root, "package.json"),
      JSON.stringify({ dependencies: { react: "19.1.0" } }),
      "utf8"
    );

    const modelStore = new ModelSelectionStore(
      path.join(root, ".mokun", "model-selection.json"),
      "qwen"
    );
    await modelStore.setDefaultModel("qwen3.5-35b-a3b");
    const selected = await modelStore.getModelForRole("main");
    expect(selected.modelId).toBe("qwen3.5-35b-a3b");

    await writeFile(
      path.join(root, ".mokun", "mcp.d", "github.json"),
      JSON.stringify({
        schemaVersion: "1.0.0",
        servers: [
          {
            name: "github",
            transport: "sse",
            enabled: true,
            timeoutMs: 3000,
            url: "https://example.com/sse"
          }
        ]
      }),
      "utf8"
    );

    const mcp = new McpAutoOnboardingService({
      globalConfigPath: path.join(root, "global-mcp.json"),
      projectConfigPath: path.join(root, ".mokun", "mcp.json"),
      dropInDirectoryPath: path.join(root, ".mokun", "mcp.d"),
      effectiveConfigPath: path.join(root, ".mokun", "mcp.effective.json")
    });
    const mcpResult = await mcp.buildAndWrite();
    expect(mcpResult.effective.servers.length).toBe(1);

    const sourceImagePath = path.join(root, "shot.png");
    await writeFile(sourceImagePath, Buffer.from(ONE_PIXEL_PNG_BASE64, "base64"));
    const ingestion = new ImageIngestionService({
      tempRootDir: path.join(root, ".mokun", "tmp", "images")
    });
    const ingested = await ingestion.ingestFromPath("smoke", sourceImagePath);
    expect(ingested.attachment).toBeDefined();

    const payload = await buildMultimodalPayload({
      text: "describe",
      attachments: [ingested.attachment!],
      policy: DEFAULT_IMAGE_BUDGET_POLICY
    });
    expect(payload.payload?.content.length).toBe(2);

    const docsync = new DocSyncService({
      workspaceRoot: root,
      fetcher: new SmokeDocFetcher()
    });
    const synced = await docsync.sync();
    expect(synced.synced.length).toBeGreaterThan(0);
    docsync.close();
  });
});
