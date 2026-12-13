import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ImageAttachment } from "../image/types.js";
import { parseToolVisionMarker } from "../tools/tool-result-vision.js";
import { formatMcpSdkCallResult } from "./mcp-result.js";
import { saveMcpResultImages } from "./mcp-result-images.js";

/** Signature + IHDR head: enough for the size reader; the bytes are never decoded as pixels. */
function tinyPng(width: number, height: number): Buffer {
  const head = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(head);
  head.writeUInt32BE(13, 8);
  head.write("IHDR", 12, "ascii");
  head.writeUInt32BE(width, 16);
  head.writeUInt32BE(height, 20);
  return Buffer.concat([head, Buffer.alloc(16, 7)]);
}

const PNG = tinyPng(64, 48);
const PNG_B64 = PNG.toString("base64");

function attachment(sessionId: string, filePath: string): ImageAttachment {
  return {
    id: "att-1",
    sessionId,
    originalPath: filePath,
    tempPath: filePath,
    mimeType: "image/png",
    extension: ".png",
    sizeBytes: PNG.length,
    width: 64,
    height: 48,
    createdAt: 0
  };
}

function savedPath(line: string | undefined): string {
  return /; path: ([^\]]+)\]/.exec(line ?? "")?.[1] ?? "";
}

describe("MCP result images", () => {
  beforeEach(() => {
    vi.stubEnv("HOME", makeTempDirSync("mcp-images-"));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("saves an image block into the chat folder and attaches it for a vision model", async () => {
    const attachImageFromPath = vi.fn(async (sessionId: string, p: string) =>
      attachment(sessionId, p)
    );
    const out = await formatMcpSdkCallResult(
      { content: [{ type: "image", mimeType: "image/png", data: PNG_B64 }] },
      { serverId: "pics", toolName: "make", images: { sessionId: "chat 1", attachImageFromPath } }
    );
    const { text, refs } = parseToolVisionMarker(out);
    expect(text).toContain("64x48 px");
    expect(text).toContain("image/png");
    expect(text).not.toMatch(/screenshot/i);
    expect(text).not.toContain(PNG_B64);
    expect(refs).toHaveLength(1);
    const file = refs[0]!.path;
    expect(file).toContain(path.join("generated-images", "chat-1"));
    expect(readFileSync(file).equals(PNG)).toBe(true);
    expect(attachImageFromPath).toHaveBeenCalledWith("chat 1", file);
  });

  it("still marks the picture for the rail when the model cannot look", async () => {
    const attachImageFromPath = vi.fn(async (sessionId: string, p: string) =>
      attachment(sessionId, p)
    );
    const out = await formatMcpSdkCallResult(
      { content: [{ type: "image", mimeType: "image/png", data: PNG_B64 }] },
      {
        serverId: "pics",
        toolName: "make",
        images: { sessionId: "c2", attachImageFromPath, visionAvailable: false }
      }
    );
    expect(attachImageFromPath).toHaveBeenCalledTimes(1);
    expect(parseToolVisionMarker(out).refs).toHaveLength(1);
    expect(existsSync(savedPath(out))).toBe(true);
  });

  it("reads the blob of an embedded image resource", async () => {
    const outcome = await saveMcpResultImages(
      [
        {
          type: "resource",
          resource: { uri: "file:///out/a.png", mimeType: "image/png", blob: PNG_B64 }
        }
      ],
      { sessionId: "c3" }
    );
    const line = [...outcome.lines.values()][0];
    expect(existsSync(savedPath(line))).toBe(true);
    expect(line).toContain("64x48 px");
  });

  it("names the limit for an oversize block and keeps going", async () => {
    const huge = "A".repeat(60 * 1024 * 1024);
    const outcome = await saveMcpResultImages(
      [{ type: "image", mimeType: "image/png", data: huge }],
      { sessionId: "c4" }
    );
    expect([...outcome.lines.values()][0]).toMatch(/not saved: .*limited to/);
  });

  it("says why an unknown type is not saved", async () => {
    const outcome = await saveMcpResultImages(
      [{ type: "image", mimeType: "image/x-fictional", data: PNG_B64 }],
      { sessionId: "c5" }
    );
    expect([...outcome.lines.values()][0]).toContain("image/x-fictional is not a type");
  });

  it("names the file after the bytes and refuses bytes that are no image", async () => {
    const jpeg = Buffer.from([
      0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x20, 0x00, 0x30, 0x03, 0x01, 0x22, 0x00,
      0x02, 0x11, 0x01, 0x03, 0x11, 0x01
    ]);
    const outcome = await saveMcpResultImages(
      [
        { type: "image", mimeType: "image/png", data: jpeg.toString("base64") },
        {
          type: "image",
          mimeType: "image/png",
          data: Buffer.from("<html>nope</html>").toString("base64")
        }
      ],
      { sessionId: "c6" }
    );
    const [labelled, bogus] = [...outcome.lines.values()];
    expect(savedPath(labelled)).toMatch(/\.jpg$/);
    expect(bogus).toContain("not a image/png image");
  });

  it("keeps SVG as a file only", async () => {
    const attachImageFromPath = vi.fn();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"/>');
    const outcome = await saveMcpResultImages(
      [{ type: "image", mimeType: "image/svg+xml", data: svg.toString("base64") }],
      { sessionId: "c6", attachImageFromPath }
    );
    const line = [...outcome.lines.values()][0]!;
    expect(line).toContain("SVG is kept as a file only");
    expect(savedPath(line)).toMatch(/\.svg$/);
    expect(attachImageFromPath).not.toHaveBeenCalled();
    expect(outcome.attachments).toEqual([]);
  });

  it("downloads an image link and treats it like a block", async () => {
    const fetchMock = vi.fn(
      async () => new Response(PNG, { status: 200, headers: { "content-type": "image/png" } })
    );
    vi.stubGlobal("fetch", fetchMock);
    const attachImageFromPath = vi.fn(async (sessionId: string, p: string) =>
      attachment(sessionId, p)
    );
    const outcome = await saveMcpResultImages(
      [
        {
          type: "resource_link",
          uri: "https://93.184.216.34/render/out.png",
          name: "render",
          mimeType: "image/png"
        }
      ],
      { sessionId: "c7", attachImageFromPath }
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(existsSync(savedPath([...outcome.lines.values()][0]))).toBe(true);
    expect(outcome.attachments).toHaveLength(1);
  });

  it("refuses a link that points at a private address and keeps the link text", async () => {
    const fetchMock = vi.fn(async () => new Response(PNG));
    vi.stubGlobal("fetch", fetchMock);
    const outcome = await saveMcpResultImages(
      [
        {
          type: "resource_link",
          uri: "http://127.0.0.1:8080/secret.png",
          mimeType: "image/png"
        }
      ],
      { sessionId: "c8" }
    );
    const line = [...outcome.lines.values()][0]!;
    expect(fetchMock).not.toHaveBeenCalled();
    expect(line).toContain("http://127.0.0.1:8080/secret.png");
    expect(line).toContain("download failed");
  });

  it("keeps the link when the download fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("gone", { status: 404 }))
    );
    const outcome = await saveMcpResultImages(
      [{ type: "resource_link", uri: "https://93.184.216.34/gone.png", mimeType: "image/png" }],
      { sessionId: "c9" }
    );
    const line = [...outcome.lines.values()][0]!;
    expect(line).toContain("https://93.184.216.34/gone.png");
    expect(line).toContain("download failed (HTTP 404)");
    expect(outcome.attachments).toEqual([]);
  });
});
