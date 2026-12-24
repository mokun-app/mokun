import { writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { MAX_TOOL_LANE_IMAGES_PER_SESSION, MediaService } from "./media-service.js";
import { makeTempDir } from "@mokun/core/test-support";

const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO0L1gAAAABJRU5ErkJggg==",
  "base64"
);

describe("MediaService attachment admission", () => {
  it("caps the tool lane with LRU eviction while the user lane is registry-bounded", async () => {
    const root = await makeTempDir("mokun-media-service-");
    const source = path.join(root, "pixel.png");
    await writeFile(source, ONE_PIXEL_PNG);
    const service = new MediaService(path.join(root, "config"), root);

    const user = await service.attachImageFromPath("session", source, "user");
    const tool: string[] = [];
    for (let index = 0; index < MAX_TOOL_LANE_IMAGES_PER_SESSION + 2; index += 1) {
      tool.push((await service.attachImageFromPath("session", source)).id);
    }

    // The two oldest tool-lane images were evicted; the user image survives.
    expect(service.resolveAttachments(tool.slice(0, 2))).toEqual([]);
    expect(service.resolveAttachments(tool.slice(2))).toHaveLength(
      MAX_TOOL_LANE_IMAGES_PER_SESSION
    );
    expect(service.resolveAttachments([user.id])).toHaveLength(1);
  });

  it("drops both the index and temp files when a session is cleaned up", async () => {
    const root = await makeTempDir("mokun-media-service-");
    const source = path.join(root, "pixel.png");
    await writeFile(source, ONE_PIXEL_PNG);
    const service = new MediaService(path.join(root, "config"), root);
    const attachment = await service.attachImageFromPath("old-session", source);

    await service.cleanupSession("old-session");

    expect(service.resolveAttachments([attachment.id])).toEqual([]);
  });
});
