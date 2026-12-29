// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChatCanvasPane, type ChatCanvasPaneProps } from "./ChatCanvasPane.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";

// The text pane is a lazy chunk (CodeMirror, Markdown); evaluate it before the
// first test so it cannot starve `waitFor`'s polling.
beforeAll(async () => {
  await import("./CanvasTextBody.js");
}, 60_000);

function textLoader(body: string): ArtifactPreviewLoader {
  return {
    prepare: vi.fn().mockResolvedValue({ previewId: "p1", kind: "text", mimeType: "text/plain" }),
    read: vi.fn().mockResolvedValue({
      bytes: new TextEncoder().encode(body),
      mimeType: "text/plain"
    }),
    close: vi.fn().mockResolvedValue(undefined)
  };
}

function pane(props: Partial<ChatCanvasPaneProps> & { relativePath: string | null }) {
  return (
    <ChatCanvasPane
      mode="light"
      sessionId="s1"
      loader={textLoader("<p>hi</p>")}
      onClose={() => {}}
      {...props}
    />
  );
}

describe("ChatCanvasPane source switch", () => {
  it.each(["artifacts/page.html", "artifacts/logo.svg", "artifacts/notes.md"])(
    "offers Preview | Source for %s",
    async (path) => {
      render(pane({ relativePath: path }));
      fireEvent.click(await screen.findByRole("radio", { name: "Source" }));
      await waitFor(() => expect(document.querySelector("[data-canvas-source]")).not.toBeNull(), {
        timeout: 5000
      });
      fireEvent.click(screen.getByRole("radio", { name: "Preview" }));
      await waitFor(() => expect(document.querySelector("[data-canvas-source]")).toBeNull());
    }
  );

  it("offers no switch for files that have no text view", () => {
    render(pane({ relativePath: "artifacts/data.csv" }));
    expect(screen.queryByRole("radio", { name: "Source" })).toBeNull();
  });

  it("returns to Preview when another file is pinned", async () => {
    const view = render(pane({ relativePath: "artifacts/a.html" }));
    fireEvent.click(await screen.findByRole("radio", { name: "Source" }));
    view.rerender(pane({ relativePath: "artifacts/b.html" }));
    expect(
      (screen.getByRole("radio", { name: "Preview" }) as HTMLElement).getAttribute("aria-checked")
    ).toBe("true");
  });
});

describe("ChatCanvasPane gone file", () => {
  it("shows the Mac's File is gone state and no file actions", () => {
    const loader = textLoader("x");
    render(pane({ relativePath: "artifacts/report/plan.html", missing: true, loader }));
    expect(screen.getByText("File is gone")).toBeDefined();
    expect(
      screen.getByText("plan.html is no longer on disk. Open another file from this chat.")
    ).toBeDefined();
    expect(screen.getByRole("heading", { name: "plan.html" })).toBeDefined();
    expect(screen.getByText("Missing file")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Source" })).toBeNull();
    expect(loader.prepare).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Close canvas" })).toBeDefined();
  });
});

describe("ChatCanvasPane switch canvas", () => {
  const files = [
    { path: "artifacts/a.html", name: "a.html" },
    { path: "artifacts/b.md", name: "b.md" },
    { path: "uploads/c.csv", name: "c.csv" }
  ];

  it("counts the pin among several canvases and switches through the title menu", async () => {
    const onOpenFile = vi.fn();
    render(pane({ relativePath: "artifacts/b.md", canvasFiles: files, onOpenFile }));
    expect(screen.getByText("Markdown · file 2 of 3")).toBeDefined();
    const trigger = screen.getByRole("button", { name: "b.md" });
    expect(trigger.getAttribute("title")).toBe("Switch canvas");
    fireEvent.click(trigger);
    fireEvent.click(await screen.findByRole("menuitem", { name: "c.csv" }));
    expect(onOpenFile).toHaveBeenCalledWith("uploads/c.csv");
  });

  it("keeps the plain title and kind for a single canvas", () => {
    render(
      pane({ relativePath: "artifacts/b.md", canvasFiles: files.slice(1, 2), onOpenFile: vi.fn() })
    );
    expect(screen.getByText("Markdown")).toBeDefined();
    expect(screen.queryByTitle("Switch canvas")).toBeNull();
  });
});

describe("ChatCanvasPane header menu", () => {
  it('keeps Reload in the "…" menu, with no button of its own', async () => {
    render(pane({ relativePath: "artifacts/notes.md" }));
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole("menuitem", { name: "Reload" })).toBeNull());
  });
});
