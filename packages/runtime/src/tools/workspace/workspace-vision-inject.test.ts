import { writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { AgentEventEmitter } from "../../agent/events.js";
import { HistoryManager } from "../../agent/orchestrator/history/history-manager.js";
import type { ProviderGateway } from "../../provider/provider-types.js";
import type { ImageAttachment } from "../../image/types.js";
import { appendToolVisionMarker, stripToolVisionMarker } from "../tool-result-vision.js";
import { injectWorkspaceVisionFromToolResults } from "./workspace-vision-inject.js";

const gateway = {
  chat: async () => ({ content: "", tool_calls: [] })
} as unknown as ProviderGateway;

describe("injectWorkspaceVisionFromToolResults", () => {
  it("adds a synthetic user turn with resolved attachments", async () => {
    const history = new HistoryManager(
      "orch-1",
      new AgentEventEmitter(),
      gateway,
      async () => ({ modelId: "test", role: "main", source: "default" as const }),
      180_000
    );
    history.addMessage({ role: "assistant", content: "reading qa" });
    history.addMessage({ role: "tool", tool_call_id: "tc1", content: "pending" });

    const attachment = {
      id: "img-1",
      sessionId: "sess-1",
      originalPath: "/tmp/qa.png",
      tempPath: "/tmp/store/img-1.png",
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: 512,
      width: 100,
      height: 50,
      createdAt: Date.now()
    };
    const toolContent = appendToolVisionMarker("[Image attached for vision: qa.png]", [attachment]);

    const result = await injectWorkspaceVisionFromToolResults(
      [{ id: "tc1", name: "workspace_read", content: toolContent }],
      {
        history,
        supportsVision: true,
        resolveAttachments: async (ids) => (ids.includes("img-1") ? [attachment] : [])
      }
    );

    expect(result.injectedCount).toBe(1);
    expect(result.paths).toEqual(["/tmp/qa.png"]);
    const messages = history.getHistory();
    const last = messages[messages.length - 1];
    expect(last?.role).toBe("user");
    expect(String(last?.content)).toContain("[Workspace vision]");
  });

  it("injects vision from workspace_browser_verify markers", async () => {
    const history = new HistoryManager(
      "orch-2",
      new AgentEventEmitter(),
      gateway,
      async () => ({ modelId: "test", role: "main", source: "default" as const }),
      180_000
    );
    const attachment = {
      id: "img-v",
      sessionId: "sess-1",
      originalPath: "/tmp/verify.png",
      tempPath: "/tmp/store/img-v.png",
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: 512,
      width: 200,
      height: 100,
      createdAt: Date.now()
    };
    const toolContent = appendToolVisionMarker('{"success":true}', [attachment]);
    const result = await injectWorkspaceVisionFromToolResults(
      [{ id: "tc2", name: "workspace_browser_verify", content: toolContent }],
      {
        history,
        supportsVision: true,
        resolveAttachments: async (ids) => (ids.includes("img-v") ? [attachment] : [])
      }
    );
    expect(result.injectedCount).toBe(1);
    const last = history.getHistory().at(-1);
    expect(String(last?.content)).toContain("[Browser verify vision]");
  });

  it("injects the pictures a bridged MCP tool returned", async () => {
    const history = new HistoryManager(
      "orch-mcp",
      new AgentEventEmitter(),
      gateway,
      async () => ({ modelId: "test", role: "main", source: "default" as const }),
      180_000
    );
    const attachment = {
      id: "img-mcp",
      sessionId: "sess-1",
      originalPath: "/tmp/generated-images/sess-1/image-ab12.png",
      tempPath: "/tmp/store/img-mcp.png",
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: 512,
      width: 64,
      height: 48,
      createdAt: Date.now()
    };
    const toolContent = appendToolVisionMarker("[Image saved: image/png]", [attachment]);
    const resolveAttachments = async (ids: string[]) =>
      ids.includes("img-mcp") ? [attachment] : [];
    const result = await injectWorkspaceVisionFromToolResults(
      [{ id: "tc-mcp", name: "mcp_pictures_make_picture", content: toolContent }],
      { history, supportsVision: true, resolveAttachments }
    );
    expect(result.injectedCount).toBe(1);
    expect(String(history.getHistory().at(-1)?.content)).toContain("[Tool vision]");

    const textOnly = await injectWorkspaceVisionFromToolResults(
      [{ id: "tc-mcp2", name: "mcp_pictures_make_picture", content: toolContent }],
      { history, supportsVision: false, resolveAttachments }
    );
    expect(textOnly).toMatchObject({ injectedCount: 0, skippedForTextOnlyServing: true });
  });

  it("injects the film contact sheet attached by validate_artifact", async () => {
    const history = new HistoryManager(
      "orch-film",
      new AgentEventEmitter(),
      gateway,
      async () => ({ modelId: "test", role: "main", source: "default" as const }),
      180_000
    );
    const attachment = {
      id: "img-film",
      sessionId: "sess-1",
      originalPath: "/work/chat/.mokun/verify-screenshots/verify-1.png",
      tempPath: "/tmp/store/img-film.png",
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: 512,
      width: 1134,
      height: 640,
      createdAt: Date.now()
    };
    const toolContent = appendToolVisionMarker('{"success":true}', [attachment]);
    const result = await injectWorkspaceVisionFromToolResults(
      [{ id: "tc-film", name: "validate_artifact", content: toolContent }],
      {
        history,
        supportsVision: true,
        resolveAttachments: async (ids) => (ids.includes("img-film") ? [attachment] : [])
      }
    );
    expect(result.injectedCount).toBe(1);
    expect(result.paths).toEqual([attachment.originalPath]);
    expect(String(history.getHistory().at(-1)?.content)).toContain("film contact sheet");
  });

  it("skips multimodal inject when serving vision is unavailable", async () => {
    const history = new HistoryManager(
      "orch-3",
      new AgentEventEmitter(),
      gateway,
      async () => ({ modelId: "test", role: "main", source: "default" as const }),
      180_000
    );
    const attachment = {
      id: "img-skip",
      sessionId: "sess-1",
      originalPath: "/tmp/verify-skip.png",
      tempPath: "/tmp/store/img-skip.png",
      mimeType: "image/png" as const,
      extension: ".png" as const,
      sizeBytes: 512,
      width: 200,
      height: 100,
      createdAt: Date.now()
    };
    const toolContent = appendToolVisionMarker('{"success":true}', [attachment]);
    const result = await injectWorkspaceVisionFromToolResults(
      [{ id: "tc3", name: "workspace_browser_verify", content: toolContent }],
      {
        history,
        supportsVision: false,
        resolveAttachments: async () => [attachment]
      }
    );
    expect(result.injectedCount).toBe(0);
    expect(result.skippedForTextOnlyServing).toBe(true);
    expect(result.paths).toEqual(["/tmp/verify-skip.png"]);
    expect(history.getHistory().some((m) => m.role === "user")).toBe(false);
  });

  describe("multi-image read", () => {
    const ONE_PIXEL_PNG = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64"
    );

    async function makeImages(names: string[]): Promise<ImageAttachment[]> {
      const dir = await makeTempDir("mokun-vision-multi-");
      return Promise.all(
        names.map(async (name, index) => {
          const file = path.join(dir, name);
          await writeFile(file, ONE_PIXEL_PNG);
          return {
            id: `img-${index}`,
            sessionId: "sess-1",
            originalPath: file,
            tempPath: file,
            mimeType: "image/png" as const,
            extension: ".png" as const,
            sizeBytes: ONE_PIXEL_PNG.length,
            width: 1,
            height: 1,
            createdAt: Date.now()
          };
        })
      );
    }

    function newHistory(id: string) {
      return new HistoryManager(
        id,
        new AgentEventEmitter(),
        gateway,
        async () => ({ modelId: "test", role: "main", source: "default" as const }),
        180_000
      );
    }

    /** What workspace_read returns for several image paths: one marker per section. */
    function fanoutRead(attachments: ImageAttachment[]): string {
      return attachments
        .map((a) => {
          const name = path.basename(a.originalPath);
          return `=== ${name} ===\n${appendToolVisionMarker(`[Image attached for vision: ${name}]`, [a])}`;
        })
        .join("\n\n");
    }

    const imageBlocks = (messages: Array<{ content?: unknown }>) =>
      messages.flatMap((m) =>
        Array.isArray(m.content)
          ? (m.content as Array<{ type: string }>).filter((c) => c.type === "image_url")
          : []
      );

    it("injects every image of a 3-image read, in read order", async () => {
      const images = await makeImages(["front.png", "side.png", "back.png"]);
      const history = newHistory("orch-multi-3");
      const toolContent = fanoutRead(images);
      const result = await injectWorkspaceVisionFromToolResults(
        [{ id: "tc", name: "workspace_read", content: toolContent }],
        {
          history,
          supportsVision: true,
          resolveAttachments: async (ids) =>
            [...ids].reverse().map((id) => images[Number(id.slice(4))]!)
        }
      );
      expect(result.injectedCount).toBe(3);
      expect(result.paths).toEqual(images.map((i) => i.originalPath));
      const request = await history.buildRequestMessages("sys");
      expect(imageBlocks(request)).toHaveLength(3);
      const turn = String(history.getHistory().at(-1)?.content);
      expect(turn).not.toContain("Not attached");
      expect(stripToolVisionMarker(toolContent)).not.toContain("MOKUN_TOOL_VISION");
    });

    it("attaches every image of a multi-image read", async () => {
      const images = await makeImages(["a.png", "b.png", "c.png", "d.png", "e.png"]);
      const history = newHistory("orch-multi-5");
      const result = await injectWorkspaceVisionFromToolResults(
        [{ id: "tc", name: "workspace_read", content: fanoutRead(images) }],
        { history, supportsVision: true, resolveAttachments: async () => images }
      );
      expect(result.injectedCount).toBe(5);
      expect(result.paths).toEqual(images.map((i) => i.originalPath));
      expect(String(history.getHistory().at(-1)?.content)).not.toContain("Not attached:");
      const request = await history.buildRequestMessages("sys");
      expect(imageBlocks(request)).toHaveLength(5);
      expect(JSON.stringify(request)).not.toContain("[ATTACHMENT ERROR]");
    });

    it("merges images across several results of one batch without repeats", async () => {
      const images = await makeImages(["p.png", "q.png", "r.png"]);
      const history = newHistory("orch-multi-batch");
      const result = await injectWorkspaceVisionFromToolResults(
        [
          { id: "t1", name: "workspace_read", content: fanoutRead(images.slice(0, 2)) },
          { id: "t2", name: "workspace_read", content: fanoutRead(images.slice(1)) }
        ],
        {
          history,
          supportsVision: true,
          resolveAttachments: async (ids) => ids.map((id) => images[Number(id.slice(4))]!)
        }
      );
      expect(result.paths).toEqual(images.map((i) => i.originalPath));
    });
  });
});
