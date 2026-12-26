import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

const served = vi.hoisted(() => ({ body: Buffer.alloc(600, 7) as Buffer, type: "" }));

vi.mock("../../web/web-search.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../web/web-search.js")>()),
  validateFetchUrl: () => ({ ok: true }),
  safeFetch: async () => ({
    response: new Response(new Uint8Array(served.body), {
      status: 200,
      headers: {
        "content-length": String(served.body.length),
        ...(served.type ? { "content-type": served.type } : {})
      }
    })
  })
}));

import { handleDownloadFile } from "./web-download-handler.js";
import { makeTempDir } from "@mokun/core/test-support";
import { makeWorkspaceGrant } from "../../sandbox-roots.js";

describe("handleDownloadFile in a chat session root", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("writes artifacts/ under the session root and reports the same path", async () => {
    const root = path.join(
      await makeTempDir("mokun Chat Workspace-"),
      "chats",
      "a53ff31b-bd57-458d-8ad4-bcffdc9ced1c"
    );
    const result = JSON.parse(
      await handleDownloadFile(
        root,
        {
          url: "https://cdn.example.com/t-rex.png",
          path: "artifacts/dinosaurs/t-rex.png"
        },
        {}
      )
    ) as { success: boolean; path: string };

    expect(result.success).toBe(true);
    expect(result.path).toBe("artifacts/dinosaurs/t-rex.png");
    expect(existsSync(path.join(root, "artifacts", "dinosaurs", "t-rex.png"))).toBe(true);
  });
});

describe("handleDownloadFile through planted links", () => {
  async function workspaceWithHome() {
    const base = await makeTempDir("mokun-download-links-");
    const root = path.join(base, "project");
    const home = path.join(base, "home");
    mkdirSync(path.join(root, "artifacts"), { recursive: true });
    mkdirSync(path.join(home, ".ssh"), { recursive: true });
    writeFileSync(path.join(home, ".zshrc"), "export KEEP=1\n");
    return { root, home };
  }

  it("does not write through a file link to the user's files", async () => {
    const { root, home } = await workspaceWithHome();
    symlinkSync(path.join(home, ".zshrc"), path.join(root, "artifacts", "logo.png"));
    const result = JSON.parse(
      await handleDownloadFile(root, {
        url: "https://cdn.example.com/logo.png",
        path: "artifacts/logo.png"
      })
    ) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/escapes/);
    expect(readFileSync(path.join(home, ".zshrc"), "utf8")).toBe("export KEEP=1\n");
  });

  it("does not create files through a linked directory", async () => {
    const { root, home } = await workspaceWithHome();
    symlinkSync(path.join(home, ".ssh"), path.join(root, "artifacts", "assets"));
    const result = JSON.parse(
      await handleDownloadFile(
        root,
        { url: "https://cdn.example.com/key.png" },
        { deliverableScope: { sessionId: "chat-1" } }
      )
    ) as { success: boolean };
    expect(result.success).toBe(false);
    expect(existsSync(path.join(home, ".ssh", "key.png"))).toBe(false);
  });
});

describe("handleDownloadFile small and HTML bodies", () => {
  const chatScope = { deliverableScope: { sessionId: "chat-1" } };

  afterEach(() => {
    served.body = Buffer.alloc(600, 7);
    served.type = "";
  });

  it("keeps small SVG and JSON files", async () => {
    const root = await makeTempDir("mokun-download-small-");
    served.body = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
    served.type = "image/svg+xml";
    const svg = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/icon.svg" }, chatScope)
    ) as { success: boolean; writtenPaths: string[] };
    expect(svg.success).toBe(true);
    expect(svg.writtenPaths).toEqual(["artifacts/assets/icon.svg"]);
    served.body = Buffer.from('{"a":1}');
    const json = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/d.json" }, chatScope)
    ) as { success: boolean; writtenPaths: string[] };
    expect(json.success).toBe(true);
    expect(json.writtenPaths).toEqual(["uploads/d.json"]);
  });

  it("refuses an HTML page for a pdf and keeps the existing file", async () => {
    const root = await makeTempDir("mokun-download-html-");
    mkdirSync(path.join(root, "uploads"), { recursive: true });
    writeFileSync(path.join(root, "uploads", "r.pdf"), "OLD");
    served.body = Buffer.from("<!DOCTYPE html><html><body>Not found</body></html>");
    served.type = "text/html";
    const result = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/r.pdf" }, chatScope)
    ) as { success: boolean; writtenPaths?: string[] };
    expect(result.success).toBe(false);
    expect(result.writtenPaths).toBeUndefined();
    expect(readFileSync(path.join(root, "uploads", "r.pdf"), "utf8")).toBe("OLD");
    expect(existsSync(path.join(root, "uploads", "r.pdf.part"))).toBe(false);
  });

  it("refuses an HTML page and leaves no file when none existed", async () => {
    const root = await makeTempDir("mokun-download-html2-");
    served.body = Buffer.from("  <html><head></head></html>");
    const result = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/r.pdf" }, chatScope)
    ) as { success: boolean };
    expect(result.success).toBe(false);
    expect(existsSync(path.join(root, "uploads", "r.pdf"))).toBe(false);
  });

  it("accepts HTML when an html file was requested", async () => {
    const root = await makeTempDir("mokun-download-html3-");
    served.body = Buffer.from("<!doctype html><title>x</title>");
    const result = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/p.html" }, chatScope)
    ) as { success: boolean };
    expect(result.success).toBe(true);
  });
});

describe("handleDownloadFile destination", () => {
  const chat = { deliverableScope: { sessionId: "chat-1" } };

  it("saves into the workspace root by default on the code surface", async () => {
    const root = await makeTempDir("mokun-download-code-");
    const photo = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/logo.png" })
    ) as { success: boolean; path: string };
    const data = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/data.zip?v=2" })
    ) as { success: boolean; path: string };
    expect(photo.path).toBe("logo.png");
    expect(data.path).toBe("data.zip");
    expect(existsSync(path.join(root, "logo.png"))).toBe(true);
    expect(existsSync(path.join(root, "artifacts"))).toBe(false);
    expect(existsSync(path.join(root, "uploads"))).toBe(false);
  });

  it("keeps the chat folders for images and other files", async () => {
    const root = await makeTempDir("mokun-download-chat-");
    const photo = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/logo.png" }, chat)
    ) as { path: string };
    const data = JSON.parse(
      await handleDownloadFile(root, { url: "https://cdn.example.com/data.zip" }, chat)
    ) as { path: string };
    expect(photo.path).toBe("artifacts/assets/logo.png");
    expect(data.path).toBe("uploads/data.zip");
  });

  it("maps a relative path into the attached working folder", async () => {
    const base = await makeTempDir("mokun-download-grant-");
    const root = path.join(base, "chat");
    const folder = path.join(base, "project");
    mkdirSync(root, { recursive: true });
    mkdirSync(folder, { recursive: true });
    const result = JSON.parse(
      await handleDownloadFile(
        root,
        { url: "https://cdn.example.com/logo.png", path: "img/logo.png" },
        { ...chat, grants: [makeWorkspaceGrant("working-folder", folder, "write")] }
      )
    ) as { success: boolean; path: string };
    expect(result.success).toBe(true);
    expect(existsSync(path.join(folder, "img", "logo.png"))).toBe(true);
    expect(existsSync(path.join(root, "img"))).toBe(false);
    expect(path.resolve(result.path)).toBe(path.join(folder, "img", "logo.png"));
  });

  it("refuses a path that leaves the workspace", async () => {
    const base = await makeTempDir("mokun-download-escape-");
    const root = path.join(base, "project");
    mkdirSync(root, { recursive: true });
    const result = JSON.parse(
      await handleDownloadFile(root, {
        url: "https://cdn.example.com/logo.png",
        path: "../outside.png"
      })
    ) as { success: boolean; error: string };
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/escapes/);
    expect(existsSync(path.join(base, "outside.png"))).toBe(false);
  });
});
