// @vitest-environment jsdom
import { withGroups } from "../../test/fixtures/turn-groups.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PreviewHandle } from "../../infrastructure/tauri/desktop-bridge.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { readChatMessage } from "../../domain/presentation.js";
import { StepDetailProvider } from "./step-detail-host.js";
import { StepImageHostProvider } from "./step-image-host.js";
import { TurnSteps } from "./TurnSteps.js";
import { turnGroupExpansion } from "./turn-group-expansion.js";

const ABSOLUTE = "/work/demo/layouts/hero.png";

function loaderFor(kind: PreviewHandle["kind"] = "image"): {
  loader: ArtifactPreviewLoader;
  prepare: ReturnType<typeof vi.fn>;
  close: ReturnType<typeof vi.fn>;
} {
  const prepare = vi.fn(
    async (sessionId: string, relativePath: string): Promise<PreviewHandle> => ({
      previewId: "preview-1",
      sessionId,
      relativePath,
      mimeType: "image/png",
      kind,
      byteLength: 4
    })
  );
  const close = vi.fn(async () => undefined);
  const loader: ArtifactPreviewLoader = {
    prepare,
    read: async (handle) => ({
      mimeType: handle.mimeType,
      kind: handle.kind,
      bytes: new Uint8Array([1, 2, 3, 4])
    }),
    close
  };
  return { loader, prepare, close };
}

const turn = withGroups({
  turnId: "t1",
  startedAt: 1,
  steps: [
    {
      id: "s1",
      kind: "tool",
      phase: "completed",
      title: "Attached …/layouts/hero.png",
      summary: `Attached ${ABSOLUTE} for vision`,
      icon: "image",
      toolName: "workspace_read",
      toolCallId: "call-1",
      targetPath: ABSOLUTE
    }
  ]
});

const toolMessage = readChatMessage({
  id: "m1",
  order: 1,
  role: "tool",
  text: "",
  toolCallId: "call-1",
  presentation: {
    kind: "tool",
    phase: "completed",
    title: "Attached",
    summary: "",
    icon: "image",
    detail: { images: [ABSOLUTE] }
  }
});

/** The call's row: the group's header may carry its title too, so the row is the last of that name. */
const lineButton = (): HTMLElement =>
  screen.getAllByRole("button", { name: /Attached …\/layouts\/hero\.png/ }).at(-1) as HTMLElement;

function renderRail(loader: ArtifactPreviewLoader | null): void {
  render(
    <StepImageHostProvider loader={loader} sessionId="s-1" workspaceRoot="/work/demo">
      <StepDetailProvider messages={toolMessage ? [toolMessage] : []}>
        <TurnSteps mode="light" live={false} turn={turn} />
      </StepDetailProvider>
    </StepImageHostProvider>
  );
  // Every group folds under its header.
  fireEvent.click(screen.getByRole("button", { expanded: false }));
}

describe("rail step image preview", () => {
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:hero");
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    turnGroupExpansion.clear();
  });

  it("shows the picture when the step is expanded and releases the bytes", async () => {
    const { loader, prepare, close } = loaderFor();
    renderRail(loader);
    expect(screen.queryByRole("img")).toBeNull();

    const line = lineButton();
    expect(line.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(line);
    expect(line.getAttribute("aria-expanded")).toBe("true");

    const image = await screen.findByRole("img", { name: "hero.png" });
    expect(image.getAttribute("src")).toBe("blob:hero");
    expect(prepare).toHaveBeenCalledWith("s-1", ABSOLUTE);
    expect(close).toHaveBeenCalledWith("preview-1");

    fireEvent.click(line);
    // The body folds away over `standard` and is released once it has left.
    expect(screen.queryByRole("img")).toBeNull();
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:hero"));
  });

  it("opens the bare picture and closes it on Escape, ✕ and a click beside it", async () => {
    const { loader } = loaderFor();
    renderRail(loader);
    fireEvent.click(lineButton());
    const open = await screen.findByRole("button", { name: "Open hero.png larger" });

    fireEvent.click(open);
    let dialog = screen.getByRole("dialog", { name: "hero.png preview" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.querySelector("img")?.getAttribute("src")).toBe("blob:hero");
    // The picture only: no title row, no card surface around it.
    expect(screen.queryByRole("heading")).toBeNull();
    expect((dialog as HTMLElement).style.background).toBe("");
    expect((dialog as HTMLElement).style.boxShadow).toBe("");
    // The layer around the picture is transparent to the pointer.
    expect(
      (dialog.querySelector("[data-role='step-image-lightbox']") as HTMLElement).style.pointerEvents
    ).toBe("none");

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Open hero.png larger" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Open hero.png larger" }));
    dialog = screen.getByRole("dialog", { name: "hero.png preview" });
    // A press on the picture itself keeps it open; beside it, it closes.
    fireEvent.mouseDown(dialog.querySelector("img") as Element);
    expect(screen.queryByRole("dialog")).not.toBeNull();
    fireEvent.mouseDown(dialog);
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Open hero.png larger" }));
    dialog = screen.getByRole("dialog", { name: "hero.png preview" });
    const backdrop = dialog.closest("[style*='z-index']")?.firstElementChild;
    expect(backdrop).toBeTruthy();
    fireEvent.mouseDown(backdrop as Element);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says the picture is gone when the bytes are not an image, never the tool text", async () => {
    const { loader } = loaderFor("unsupported");
    renderRail(loader);
    fireEvent.click(lineButton());
    await waitFor(() => expect(screen.getByText("Image no longer available")).toBeTruthy());
    expect(document.querySelector("[data-role='step-detail-body']")?.textContent).toBe(
      "Image no longer available"
    );
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("says the picture is unavailable without the desktop bridge", () => {
    renderRail(null);
    fireEvent.click(lineButton());
    expect(screen.getByText("Image no longer available")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
