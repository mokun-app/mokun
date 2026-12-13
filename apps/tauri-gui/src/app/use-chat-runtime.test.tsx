// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShellChatView } from "../application/chat-store.js";

const bridge = vi.hoisted(() => ({
  prepareArtifactPreview: vi.fn(async () => ({ previewId: "p1" })),
  readArtifactPreview: vi.fn(),
  closeArtifactPreview: vi.fn(),
  desktopBridgeAvailable: () => true
}));
vi.mock("../infrastructure/tauri/desktop-bridge.js", () => bridge);
vi.mock("../infrastructure/tauri/design-bridge.js", () => ({
  stageDesignPreview: vi.fn(),
  releaseDesignPreview: vi.fn()
}));

import { useArtifactPreviewLoader } from "./use-chat-runtime.js";

const view = { stream: { connectionId: "c1" } } as unknown as ShellChatView;

describe("useArtifactPreviewLoader", () => {
  beforeEach(() => bridge.prepareArtifactPreview.mockClear());

  it("asks the native bridge for a working-folder file by its @fs ref and a chat file as it is", async () => {
    const { result } = renderHook(() => useArtifactPreviewLoader(view));
    await result.current?.prepare("s1", "/Users/me/notes/plan.md");
    await result.current?.prepare("s1", "artifacts/report.html");
    expect(bridge.prepareArtifactPreview.mock.calls).toEqual([
      ["c1", "s1", "@fs/Users/me/notes/plan.md"],
      ["c1", "s1", "artifacts/report.html"]
    ]);
  });
});
