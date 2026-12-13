// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ArtifactPreview, type ArtifactPreviewLoader } from "./ArtifactPreview.js";

interface LoaderHarness {
  loader: ArtifactPreviewLoader;
  closed: string[];
  read: ReturnType<typeof vi.fn>;
}

function makeLoader(
  kind: "image" | "html" | "text" | "pdf",
  overrides: Partial<ArtifactPreviewLoader> = {}
): LoaderHarness {
  const closed: string[] = [];
  const read = vi.fn(async () => ({
    mimeType: kind === "image" ? "image/png" : "text/plain",
    kind,
    bytes: new Uint8Array([104, 105])
  }));
  const loader: ArtifactPreviewLoader = {
    prepare: async (_sessionId, relativePath) => ({
      previewId: "p1",
      sessionId: "s1",
      relativePath,
      mimeType: kind === "image" ? "image/png" : "text/plain",
      kind,
      byteLength: 2
    }),
    read,
    close: async (id) => {
      closed.push(id);
    },
    ...overrides
  };
  return { loader, closed, read };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ArtifactPreview", () => {
  it("renders nothing without a selected path", () => {
    const { container } = render(
      <ArtifactPreview
        mode="light"
        sessionId="s1"
        relativePath={null}
        loader={makeLoader("text").loader}
      />
    );
    expect(container.textContent).toBe("");
  });

  it("tells the user preview needs the desktop app when no loader exists", () => {
    render(
      <ArtifactPreview mode="light" sessionId="s1" relativePath="artifacts/a.txt" loader={null} />
    );
    expect(screen.getByText(/desktop app/)).toBeDefined();
  });

  it("renders images through a blob URL and revokes it on unmount", async () => {
    const created: string[] = [];
    const revoked: string[] = [];
    (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => {
      const url = `blob:mock-${created.length}`;
      created.push(url);
      return url;
    };
    (URL as unknown as { revokeObjectURL: (url: string) => void }).revokeObjectURL = (url) => {
      revoked.push(url);
    };
    const { unmount } = render(
      <ArtifactPreview
        mode="light"
        sessionId="s1"
        relativePath="artifacts/a.png"
        loader={makeLoader("image").loader}
      />
    );
    await waitFor(() => expect(screen.getByRole("img")).toBeDefined());
    expect(screen.getByRole("img").getAttribute("src")).toBe("blob:mock-0");
    unmount();
    expect(revoked).toContain("blob:mock-0");
  });

  it("defaults HTML to its source and runs the live page in the mokun-design frame on demand", async () => {
    const frame = {
      stage: vi.fn(async () => "mokun-design://localhost/tok/artifacts/a.html"),
      release: vi.fn(async () => undefined)
    };
    render(
      <ArtifactPreview
        mode="dark"
        sessionId="s1"
        relativePath="artifacts/a.html"
        loader={makeLoader("html", { pages: { connectionId: "c1", frame } }).loader}
      />
    );
    expect(await screen.findByLabelText("File source")).toBeDefined();
    expect(screen.queryByTitle("artifacts/a.html")).toBeNull();

    fireEvent.click(screen.getByText("Preview"));
    const page = await screen.findByTitle("artifacts/a.html");
    expect(page.tagName).toBe("IFRAME");
    // CONTRACTS §8: an opaque sandboxed origin on the mokun-design scheme, never same-origin.
    expect(page.getAttribute("sandbox")).toBe("allow-scripts allow-modals allow-forms");
    expect(page.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.stage).toHaveBeenCalledWith("c1", "s1", "artifacts/a.html");
  });

  it("keeps HTML on its source without the desktop page frames", async () => {
    render(
      <ArtifactPreview
        mode="light"
        sessionId="s1"
        relativePath="artifacts/a.html"
        loader={makeLoader("html").loader}
      />
    );
    fireEvent.click(await screen.findByText("Preview"));
    expect(screen.getByLabelText("File source")).toBeDefined();
    expect(screen.queryByTitle("artifacts/a.html")).toBeNull();
  });

  it("closes the native handle on unmount", async () => {
    const active = makeLoader("text");
    const { unmount } = render(
      <ArtifactPreview
        mode="light"
        sessionId="s1"
        relativePath="artifacts/a.txt"
        loader={active.loader}
      />
    );
    await waitFor(() => expect(active.read).toHaveBeenCalled());
    unmount();
    await waitFor(() => expect(active.closed).toContain("p1"));
  });

  it("surfaces load failures", async () => {
    const failing = makeLoader("text", {
      prepare: async () => {
        throw new Error("artifact too large (12MB)");
      }
    });
    render(
      <ArtifactPreview
        mode="light"
        sessionId="s1"
        relativePath="artifacts/big.bin"
        loader={failing.loader}
      />
    );
    expect(await screen.findByRole("alert")).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain("too large");
  });
});
