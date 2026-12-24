import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ExecuteOutcome } from "@mokun/runtime/ipc/browser";
import { normalizeWhiteboardSpec } from "@mokun/runtime/whiteboard-editor";
import { WhiteboardCanvas } from "./WhiteboardCanvas.js";
import type { WhiteboardHostDeps } from "./tauri-whiteboard-host.js";

const board = normalizeWhiteboardSpec({
  title: "Retro",
  frames: [{ id: "f1", name: "Went well", elements: [{ id: "s1", sticky: "Fast CI" }] }]
}).spec;

function deps(load: unknown): WhiteboardHostDeps {
  return {
    execute: vi.fn(async (): Promise<ExecuteOutcome> => ({ kind: "ok", id: "1", result: load })),
    sendMessage: vi.fn(async () => ({ ok: true, queued: false })),
    reveal: vi.fn(async () => undefined),
    openExternal: vi.fn(async () => undefined)
  };
}

describe("WhiteboardCanvas", () => {
  it("mounts the shared editor core for a whiteboard", async () => {
    const runtime = deps({ success: true, spec: board, revision: "r1" });
    const onBoardChange = vi.fn();
    render(
      <WhiteboardCanvas
        mode="light"
        sessionId="s1"
        relativePath="artifacts/retro/index.html"
        deps={runtime}
        fallback={<p>static</p>}
        onBoardChange={onBoardChange}
      />
    );
    await waitFor(() => expect(onBoardChange).toHaveBeenLastCalledWith(true));
    await waitFor(() => {
      const shadow = screen.getByTestId("whiteboard-editor").firstElementChild?.shadowRoot;
      expect(shadow?.querySelector(".wb")).not.toBeNull();
    });
    const shadow = screen.getByTestId("whiteboard-editor").firstElementChild!.shadowRoot!;
    // The board is the renderer's markup: the sticky text is there, escaped.
    expect(shadow.querySelector('[data-mokun-id="s1"]')?.textContent).toContain("Fast CI");
    // Chrome: tool rail with the sticky tool.
    expect(shadow.querySelector('[title^="Sticky note"]')).not.toBeNull();
    expect(runtime.execute).toHaveBeenCalledWith("loadWhiteboard", {
      path: "artifacts/retro/index.html",
      sessionId: "s1"
    });
  });

  it("falls back to the static preview for other HTML", async () => {
    const onBoardChange = vi.fn();
    render(
      <WhiteboardCanvas
        mode="dark"
        sessionId="s1"
        relativePath="artifacts/page/index.html"
        deps={deps({ success: false, notWhiteboard: true })}
        fallback={<p>static preview</p>}
        onBoardChange={onBoardChange}
      />
    );
    expect(await screen.findByText("static preview")).toBeTruthy();
    expect(onBoardChange).toHaveBeenLastCalledWith(false);
  });

  it("never executes artifact script: board text renders as text", async () => {
    const hostile = normalizeWhiteboardSpec({
      frames: [
        {
          name: "x",
          elements: [
            {
              id: "h1",
              sticky: '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>'
            }
          ]
        }
      ]
    }).spec;
    render(
      <WhiteboardCanvas
        mode="light"
        sessionId={null}
        relativePath="artifacts/x/index.html"
        deps={deps({ success: true, spec: hostile })}
        fallback={null}
      />
    );
    await waitFor(() =>
      expect(
        screen
          .getByTestId("whiteboard-editor")
          .firstElementChild?.shadowRoot?.querySelector('[data-mokun-id="h1"]')
      ).not.toBeNull()
    );
    const node = screen
      .getByTestId("whiteboard-editor")
      .firstElementChild!.shadowRoot!.querySelector('[data-mokun-id="h1"]')!;
    expect(node.querySelector("img,script")).toBeNull();
    expect(node.textContent).toContain("<script>");
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
  });
});
