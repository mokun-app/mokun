import { vi } from "vitest";
import { readBrowserCookieAnswer } from "../../domain/browser-cookie-import.js";
import { frameBody } from "../../test/fixtures/browser-frame.js";
import type { BrowserPanePort } from "./browser-pane-port.js";

export function fakePort(frame: unknown = null, state: unknown = null): BrowserPanePort {
  return {
    navigate: vi.fn(async () => ({ ok: true as const })),
    input: vi.fn(async () => ({})),
    resize: vi.fn(async () => {}),
    setPicking: vi.fn(async () => ({ ok: true as const })),
    pickElement: vi.fn(async () => ({
      success: true,
      id: "att-1",
      filename: "button · Sign in.md",
      attachment: { id: "att-1", label: "button · Sign in.md", kind: "document", status: "ready" }
    })),
    readFrame: vi.fn(async () =>
      frameBody({ frame, state }, frame ? [0xff, 0xd8, 0xff, 0xe0] : [])
    ),
    cookies: vi.fn(async () => readBrowserCookieAnswer({ success: true })),
    answerPrompt: vi.fn(async () => ({ ok: true as const })),
    chooseUploadFiles: vi.fn(async () => ({ ok: true as const })),
    openExternally: vi.fn(),
    listWorkflows: vi.fn(async () => []),
    saveWorkflow: vi.fn(async () => ({ kind: "failed" as const, reason: "" })),
    runWorkflow: vi.fn(async () => ({ ok: true as const })),
    recordWorkflow: vi.fn(async () => ({ ok: true as const })),
    stopLoading: vi.fn(async () => ({ ok: true as const })),
    findInPage: vi.fn(async () => ({ count: 3, current: 1 })),
    setZoom: vi.fn(async (level: number) => ({ ok: true as const, zoom: level })),
    suggest: vi.fn(async () => []),
    pickRegion: vi.fn(async () => ({ success: true })),
    devtools: vi.fn(async () => ({ kind: "failed" as const, reason: "" })),
    pickRow: vi.fn(async () => ({ success: true, id: "row-1" })),
    stopAgent: vi.fn(async () => {}),
    drive: vi.fn(async () => ({ ok: true as const })),
    openDownload: vi.fn(async () => ({ ok: true as const })),
    launchpad: vi.fn(async () => null),
    startScript: vi.fn(async () => ({ ok: true as const, alreadyRunning: false })),
    recentPages: vi.fn(async () => ({ persisted: true, pages: [] })),
    restartTask: vi.fn(async () => ({ ok: true as const })),
    compareBefore: vi.fn(async () => ({ kind: "failed" as const, message: "" })),
    isDevOrigin: vi.fn(async () => false)
  };
}
