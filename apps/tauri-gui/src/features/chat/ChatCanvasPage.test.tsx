// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignPreviewUnit } from "../../domain/design-catalog.js";
import type { DesignExportArtifact, DesignExportFormat } from "../../domain/design-export.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { ChatCanvasPane, type CanvasOpenInDesign } from "./ChatCanvasPane.js";
import type { PageKind } from "../../ui/actions/ui-page-kinds.js";
import type { CanvasPageTools } from "./use-canvas-html-page.js";

const BASE = `mokun-design://localhost/${"c".repeat(32)}/`;
const PAGE = "artifacts/deck/index.html";

function unit(exports?: DesignExportFormat[]): DesignPreviewUnit {
  return {
    sessionId: "s1",
    unit: "artifacts/deck",
    modifiedAt: 1,
    pages: [{ sessionId: "s1", ref: PAGE, absolutePath: `/chats/s1/${PAGE}`, modifiedAt: 1 }],
    ...(exports ? { exports } : {})
  };
}

function setup(
  options: {
    tools?: Partial<CanvasPageTools> | null;
    relativePath?: string;
    fullscreen?: (on: boolean) => void;
    onToggleExpanded?: () => void;
    expanded?: boolean;
    openInDesign?: CanvasOpenInDesign;
    pageKind?: PageKind;
  } = {}
) {
  const frame = {
    stage: vi.fn(async (_c: string, _s: string, ref: string) => `${BASE}${ref}`),
    release: vi.fn(async () => undefined)
  };
  const loader: ArtifactPreviewLoader = {
    prepare: vi.fn(),
    read: vi.fn(),
    close: vi.fn(),
    pages: { connectionId: "c1", frame }
  };
  const exportArtifact = vi.fn<DesignExportArtifact>(async () => "/Users/me/Desktop/deck.pdf");
  const tools: CanvasPageTools | undefined =
    options.tools === null
      ? undefined
      : { exportArtifact, units: [unit(["pdf", "pptx", "mp4"])], draft: null, ...options.tools };
  const props = {
    mode: "light" as const,
    sessionId: "s1",
    loader,
    pageTools: tools,
    fullscreen: options.fullscreen,
    onToggleExpanded: options.onToggleExpanded,
    expanded: options.expanded ?? false,
    openInDesign: options.openInDesign,
    pageKind: options.pageKind,
    onClose: () => {}
  };
  const view = render(<ChatCanvasPane {...props} relativePath={options.relativePath ?? PAGE} />);
  return { view, props, frame, exportArtifact };
}

async function pageFrame(): Promise<HTMLIFrameElement> {
  return waitFor(() => {
    const found = document.querySelector("iframe");
    expect(found).not.toBeNull();
    return found!;
  });
}

/** The page agent speaks: a message from the frame's own window. */
function agentSays(frame: HTMLIFrameElement, message: Record<string, unknown>): void {
  act(() => {
    window.dispatchEvent(
      new MessageEvent("message", {
        data: { mokunDesignPreview: message },
        source: frame.contentWindow
      })
    );
  });
}

/** An entry of the header's "…" menu. */
function choose(name: string): void {
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("Canvas page: export", () => {
  it("offers the formats the runtime names for the page and saves through the design export", async () => {
    const { exportArtifact } = setup();
    await pageFrame();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem")).toHaveLength(3);
    for (const name of ["PDF", "PowerPoint (editable)", "Video (MP4)"]) {
      expect(within(menu).getByRole("menuitem", { name })).toBeDefined();
    }
    fireEvent.click(within(menu).getByRole("menuitem", { name: "PDF" }));
    await waitFor(() =>
      expect(exportArtifact).toHaveBeenCalledWith("c1", "s1", PAGE, "pdf", expect.anything())
    );
    expect(await screen.findByText("Saved the PDF as “deck.pdf”.")).toBeDefined();
  });

  it("asks a recording's length before it exports", async () => {
    const { exportArtifact } = setup();
    await pageFrame();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Video (MP4)" }));
    expect(exportArtifact).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("menuitem", { name: "10 seconds" }));
    await waitFor(() => expect(exportArtifact).toHaveBeenCalledTimes(1));
    expect(exportArtifact.mock.calls[0]?.slice(3, 5)).toEqual([
      "mp4",
      expect.objectContaining({ duration: 10, device: "fit" })
    ]);
  });

  it("offers nothing the runtime did not name", async () => {
    setup({ tools: { units: [] } });
    await pageFrame();
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
    setup({ tools: null });
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });

  it("drops the result of an export for a page that is no longer shown", async () => {
    let finish: (path: string | null) => void = () => undefined;
    const exportArtifact = vi.fn<DesignExportArtifact>(
      () => new Promise<string | null>((resolve) => (finish = resolve))
    );
    const { view, props } = setup({ tools: { exportArtifact } });
    await pageFrame();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "PDF" }));
    await waitFor(() => expect(exportArtifact).toHaveBeenCalled());
    view.rerender(<ChatCanvasPane {...props} relativePath="artifacts/other/index.html" />);
    await act(async () => finish("/Users/me/Desktop/deck.pdf"));
    expect(screen.queryByText("Saved the PDF as “deck.pdf”.")).toBeNull();
  });
});

describe("Canvas page: devices and zoom", () => {
  it("lays the page out at the device's size from the Design preview's table", async () => {
    setup();
    const page = await pageFrame();
    fireEvent.click(screen.getByRole("button", { name: /^Device: Fit/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Phone" }));
    expect(page.style.width).toBe("390px");
    expect(page.style.height).toBe("844px");
    fireEvent.click(screen.getByRole("button", { name: /^Device: Phone/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "200%" }));
    expect(page.style.transform).toBe("scale(2)");
  });
});

describe("Canvas page: deck and film", () => {
  it("steps a deck page through the page agent", async () => {
    setup();
    const page = await pageFrame();
    expect(document.querySelector("[data-canvas-deck-bar]")).toBeNull();
    agentSays(page, { type: "deck", index: 1, total: 5 });
    expect(screen.getByText("Slide 2 of 5")).toBeDefined();
    const post = vi.spyOn(page.contentWindow!, "postMessage");
    fireEvent.click(screen.getByRole("button", { name: "Next slide (→)" }));
    expect(post).toHaveBeenCalledWith(
      { mokunDesignPreviewHost: { type: "deckGo", command: "next" } },
      "*"
    );
  });

  it("presents a deck from the slide it is on and turns slides with the keys", async () => {
    const fullscreen = vi.fn();
    setup({ fullscreen, onToggleExpanded: vi.fn() });
    const page = await pageFrame();
    agentSays(page, { type: "deck", index: 3, total: 9 });
    const post = vi.spyOn(page.contentWindow!, "postMessage");
    choose("Present");
    expect(fullscreen).toHaveBeenLastCalledWith(true);
    // The same frame stays: it is not loaded again, so the slide stays.
    expect(document.querySelector("iframe")).toBe(page);
    expect(screen.getByText("Slide 4 of 9")).toBeDefined();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(post).toHaveBeenCalledWith(
      { mokunDesignPreviewHost: { type: "deckGo", command: "next" } },
      "*"
    );
  });

  it("ends Present when Esc is typed into the page, and leaves Expand the same way", async () => {
    const fullscreen = vi.fn();
    const onToggleExpanded = vi.fn();
    const first = setup({ fullscreen, onToggleExpanded });
    const page = await pageFrame();
    agentSays(page, { type: "deck", index: 0, total: 3 });
    choose("Present");
    expect(fullscreen).toHaveBeenLastCalledWith(true);
    onToggleExpanded.mockClear();
    // Present asked for the expand state; the page's Esc ends it and gives that state back.
    agentSays(page, { type: "escape" });
    expect(fullscreen).toHaveBeenLastCalledWith(false);
    expect(onToggleExpanded).toHaveBeenCalledOnce();
    first.view.unmount();

    const expandedToggle = vi.fn();
    setup({ expanded: true, onToggleExpanded: expandedToggle });
    agentSays(await pageFrame(), { type: "escape" });
    expect(expandedToggle).toHaveBeenCalledOnce();
  });

  it("zooms the page with the chords typed on the pane's own chrome", async () => {
    setup();
    const page = await pageFrame();
    const more = screen.getByRole("button", { name: "More" });
    more.focus();
    fireEvent.keyDown(more, { key: "=", metaKey: true });
    await waitFor(() => expect(page.style.transform).toMatch(/^scale\(/));
    fireEvent.keyDown(more, { key: "0", metaKey: true });
    await waitFor(() => expect(page.style.transform).toBe(""));
  });

  it("shows the film bar of a motion page and moves the film", async () => {
    setup();
    const page = await pageFrame();
    expect(document.querySelector("[data-design-motion-bar]")).toBeNull();
    agentSays(page, {
      type: "motion",
      duration: 12,
      scenes: [{ id: "hook", at: 0 }],
      time: 1,
      playing: false
    });
    expect(document.querySelector("[data-design-motion-bar]")).not.toBeNull();
    const post = vi.spyOn(page.contentWindow!, "postMessage");
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    expect(post).toHaveBeenCalledWith(
      { mokunDesignPreviewHost: { type: "motionGo", command: "play" } },
      "*"
    );
  });
});

describe("Canvas page: live draft", () => {
  it("shows the draft of the pinned page while it is written and waits for the rest", async () => {
    const { view, props, frame } = setup({
      tools: { draft: { sessionId: "s1", ref: PAGE, revision: 2 } }
    });
    const page = await pageFrame();
    await waitFor(() => expect(page.getAttribute("src")).toContain("draft=1"));
    expect(screen.getByText("Drafting…")).toBeDefined();
    expect(frame.stage).toHaveBeenCalledWith("c1", "s1", PAGE);
    // What acts on a finished page waits.
    expect(
      screen.getByRole("button", { name: "Mokun is still writing this page." })
    ).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByRole("menuitem", { name: "Present" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    // The draft ends: the page itself loads.
    view.rerender(
      <ChatCanvasPane
        {...props}
        pageTools={{ ...props.pageTools!, draft: null }}
        relativePath={PAGE}
      />
    );
    await waitFor(() =>
      expect(document.querySelector("iframe")?.getAttribute("src")).not.toContain("draft=1")
    );
    expect(screen.queryByText("Drafting…")).toBeNull();
  });

  it("leaves a page alone when the draft is another file's", async () => {
    setup({ tools: { draft: { sessionId: "s1", ref: "artifacts/new/index.html", revision: 1 } } });
    const page = await pageFrame();
    expect(page.getAttribute("src")).not.toContain("draft=1");
    expect(screen.queryByText("Drafting…")).toBeNull();
  });
});

describe("Canvas page: a code workspace's page", () => {
  const MOCKUP = "/Users/me/app/.mokun/mockups/home/index.html";
  const MOCKUP_REF = "@fs/Users/me/app/.mokun/mockups/home/index.html";

  it("shows the draft its workspace-relative path names, loaded from the pinned page's own route", async () => {
    const { frame } = setup({
      relativePath: MOCKUP,
      tools: { draft: { sessionId: "s1", ref: ".mokun/mockups/home/index.html", revision: 3 } }
    });
    const page = await pageFrame();
    await waitFor(() => expect(page.getAttribute("src")).toContain("draft=1"));
    expect(frame.stage).toHaveBeenCalledWith("c1", "s1", MOCKUP_REF);
    expect(screen.getByText("Drafting…")).toBeDefined();
  });

  it("leaves the page alone when the draft is another mockup", async () => {
    setup({
      relativePath: MOCKUP,
      tools: { draft: { sessionId: "s1", ref: ".mokun/mockups/other/index.html", revision: 1 } }
    });
    const page = await pageFrame();
    expect(page.getAttribute("src")).not.toContain("draft=1");
  });

  it("keeps devices and zoom, and offers a mockup the stills the export route makes of it", async () => {
    const { exportArtifact } = setup({ relativePath: MOCKUP });
    const page = await pageFrame();
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getAllByRole("menuitem")).toHaveLength(3);
    expect(exportArtifact).not.toHaveBeenCalled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /^Device: Fit/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Phone" }));
    expect(page.style.width).toBe("390px");
  });

  it("shows Open in Design as the header's primary for a chat page and opens the one dialog", async () => {
    const open = vi.fn(async () => ({ kind: "opened" as const }));
    setup({
      openInDesign: {
        port: { folders: [], open, openExisting: vi.fn(), createFolder: vi.fn() },
        target: { sessionId: "s1", ref: PAGE, pageName: "index.html" }
      }
    });
    await pageFrame();
    fireEvent.click(screen.getByRole("button", { name: "Open in Design" }));
    const dialog = screen.getByRole("dialog", { name: "Open “index.html” in Design" });
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Open in Design" }));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        { sessionId: "s1", ref: PAGE, pageName: "index.html" },
        null,
        false
      )
    );
  });

  it("offers a code mockup the same primary and Export as a chat page", async () => {
    const open = vi.fn(async () => ({ kind: "opened" as const }));
    setup({
      relativePath: MOCKUP,
      openInDesign: {
        port: { folders: [], open, openExisting: vi.fn(), createFolder: vi.fn() },
        target: { workspace: true, seedPage: ".mokun/mockups/home.html", pageName: "home.html" }
      }
    });
    await pageFrame();
    expect(screen.getByRole("button", { name: "Open in Design" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Export" })).toBeTruthy();
  });

  it("shows Open in Design as the primary of a PowerPoint file, which has no page of its own", async () => {
    const open = vi.fn(async () => ({ kind: "opened" as const }));
    setup({
      relativePath: "artifacts/q/review.pptx",
      pageKind: "office.file",
      openInDesign: {
        port: { folders: [], open, openExisting: vi.fn(), createFolder: vi.fn() },
        target: { sessionId: "s1", ref: "artifacts/q/review.pptx", pageName: "review.pptx" }
      }
    });
    fireEvent.click(await screen.findByRole("button", { name: "Open in Design" }));
    const dialog = screen.getByRole("dialog", { name: "Open “review.pptx” in Design" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Open in Design" }));
    await waitFor(() =>
      expect(open).toHaveBeenCalledWith(
        { sessionId: "s1", ref: "artifacts/q/review.pptx", pageName: "review.pptx" },
        null,
        false
      )
    );
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });

  it("has no primary for a page that cannot go to Design", async () => {
    setup();
    await pageFrame();
    expect(screen.queryByRole("button", { name: "Open in Design" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Open in Design" })).toBeNull();
  });
});
