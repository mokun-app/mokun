import { describe, expect, it, vi } from "vitest";

import type { OpenInDesignPort } from "../features/chat/OpenInDesignPanel.js";
import { canvasOpenInDesign } from "./chat-open-in-design.js";

const port: OpenInDesignPort = {
  folders: [],
  open: vi.fn(async () => ({ kind: "opened" as const })),
  openExisting: vi.fn(),
  createFolder: vi.fn(async () => ({ folderId: "f9" }))
};

const chat = {
  sessionId: "s1",
  kind: "chat.page" as const,
  workspaceRoot: null,
  canOpen: true,
  port
};

describe("canvasOpenInDesign", () => {
  it("offers a chat page the runtime flags, whatever its age", () => {
    expect(canvasOpenInDesign({ ...chat, path: "artifacts/landing/index.html" })).toEqual({
      port,
      target: { sessionId: "s1", ref: "artifacts/landing/index.html", pageName: "index.html" }
    });
  });

  it("stays away from a page the runtime does not flag and from nothing pinned", () => {
    expect(
      canvasOpenInDesign({ ...chat, path: "artifacts/landing/index.html", canOpen: false })
    ).toBeUndefined();
    expect(canvasOpenInDesign({ ...chat, path: null })).toBeUndefined();
    expect(
      canvasOpenInDesign({ ...chat, path: "artifacts/a.html", sessionId: null })
    ).toBeUndefined();
  });

  it("stays away until the runtime named the page, and for a page already in Design", () => {
    expect(
      canvasOpenInDesign({ ...chat, kind: null, path: "artifacts/a/index.html" })
    ).toBeUndefined();
    expect(
      canvasOpenInDesign({ ...chat, kind: "design.page", path: "library/a/index.html" })
    ).toBeUndefined();
  });

  it("offers a page of the code workspace, a mockup included, by its workspace-relative path", () => {
    const code = { ...chat, workspaceRoot: "/work/shop", canOpen: false };
    expect(
      canvasOpenInDesign({
        ...code,
        kind: "code.mockup",
        path: "/work/shop/.mokun/mockups/checkout/index.html"
      })
    ).toEqual({
      port,
      target: {
        workspace: true,
        seedPage: ".mokun/mockups/checkout/index.html",
        pageName: "index.html"
      }
    });
    expect(
      canvasOpenInDesign({ ...code, kind: "repo.page", path: "/work/shop/docs/about.html" })?.target
    ).toMatchObject({ seedPage: "docs/about.html" });
  });

  it("offers a PowerPoint file of the chat the runtime flags and one of the code workspace", () => {
    expect(
      canvasOpenInDesign({ ...chat, kind: "office.file", path: "artifacts/q/review.pptx" })
    ).toEqual({
      port,
      target: { sessionId: "s1", ref: "artifacts/q/review.pptx", pageName: "review.pptx" }
    });
    const code = {
      ...chat,
      workspaceRoot: "/work/shop",
      canOpen: false,
      kind: "office.file" as const
    };
    expect(canvasOpenInDesign({ ...code, path: "/work/shop/docs/review.pptx" })).toEqual({
      port,
      target: { workspace: true, seedPage: "docs/review.pptx", pageName: "review.pptx" }
    });
    expect(
      canvasOpenInDesign({
        ...chat,
        canOpen: false,
        kind: "office.file",
        path: "library/review.pptx"
      })
    ).toBeUndefined();
  });

  it("stays away from a workspace page outside the workspace or without a workspace", () => {
    const code = {
      ...chat,
      kind: "repo.page" as const,
      workspaceRoot: "/work/shop",
      canOpen: false
    };
    expect(canvasOpenInDesign({ ...code, path: "/elsewhere/page.html" })).toBeUndefined();
    expect(canvasOpenInDesign({ ...code, path: "page.html" })).toBeUndefined();
    expect(
      canvasOpenInDesign({ ...code, workspaceRoot: null, path: "/work/shop/a.html" })
    ).toBeUndefined();
  });
});
