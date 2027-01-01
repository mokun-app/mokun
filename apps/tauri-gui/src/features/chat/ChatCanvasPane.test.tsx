// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ChatCanvasPane } from "./ChatCanvasPane.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";

// The text pane is a lazy chunk (CodeMirror, Markdown). Loading it inside the
// first test evaluates it on the main thread and starves `waitFor`'s polling;
// pay that cost before the tests run instead.
beforeAll(async () => {
  await import("./CanvasTextBody.js");
}, 60_000);

/** An entry of the header's "…" menu. */
function choose(name: string): void {
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("ChatCanvasPane", () => {
  it("shows the empty hint when no artifact is selected", () => {
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath={null}
        loader={null}
        onClose={() => {}}
      />
    );
    expect(
      screen.getByText("Open a file from this chat to see it beside the conversation.")
    ).toBeDefined();
    expect(screen.getByText("Nothing pinned")).toBeDefined();
    expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
  });

  it("titles the card with the file name and kind, and reloads on demand", async () => {
    const loader: ArtifactPreviewLoader = {
      prepare: vi
        .fn()
        .mockResolvedValue({ previewId: "p1", kind: "text" as const, mimeType: "text/plain" }),
      read: vi.fn().mockResolvedValue({
        bytes: new TextEncoder().encode("hello"),
        mimeType: "text/plain"
      }),
      close: vi.fn().mockResolvedValue(undefined)
    };
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/report/notes.md"
        loader={loader}
        onClose={() => {}}
      />
    );
    expect(screen.getByRole("heading", { name: "notes.md" })).toBeDefined();
    expect(screen.getByText("Markdown")).toBeDefined();
    await waitFor(() => expect(loader.prepare).toHaveBeenCalledTimes(1));
    choose("Reload");
    await waitFor(() => expect(loader.prepare).toHaveBeenCalledTimes(2));
  });

  it("loads the selected artifact and closes on demand", async () => {
    const loader: ArtifactPreviewLoader = {
      prepare: vi.fn().mockResolvedValue({
        previewId: "p1",
        kind: "text" as const,
        mimeType: "text/plain"
      }),
      read: vi.fn().mockResolvedValue({
        bytes: new TextEncoder().encode("hello"),
        mimeType: "text/plain"
      }),
      close: vi.fn().mockResolvedValue(undefined)
    };
    const onClose = vi.fn();
    render(
      <ChatCanvasPane
        mode="dark"
        sessionId="s1"
        relativePath="artifacts/a.txt"
        loader={loader}
        onClose={onClose}
      />
    );
    await waitFor(() => expect(loader.prepare).toHaveBeenCalledWith("s1", "artifacts/a.txt"));
    expect(await screen.findByText("hello")).toBeDefined();
    fireEvent.click(screen.getByLabelText("Close canvas"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("offers Expand only while a split is possible", () => {
    const onToggleExpanded = vi.fn();
    const { rerender } = render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath={null}
        loader={null}
        allowsSplit
        onToggleExpanded={onToggleExpanded}
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Fill the window" }));
    expect(onToggleExpanded).toHaveBeenCalledTimes(1);
    rerender(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath={null}
        loader={null}
        allowsSplit={false}
        onToggleExpanded={onToggleExpanded}
        onClose={() => {}}
      />
    );
    expect(screen.queryByRole("button", { name: /canvas$/, pressed: false })).toBeNull();
    expect(screen.queryByRole("button", { name: "Fill the window" })).toBeNull();
  });

  it("leaves Expand on Escape first, then closes", () => {
    const onToggleExpanded = vi.fn();
    const onClose = vi.fn();
    const { rerender } = render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath={null}
        loader={null}
        expanded
        onToggleExpanded={onToggleExpanded}
        onClose={onClose}
      />
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onToggleExpanded).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    rerender(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath={null}
        loader={null}
        expanded={false}
        onToggleExpanded={onToggleExpanded}
        onClose={onClose}
      />
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("ignores Escape typed into a field outside the canvas", () => {
    const onClose = vi.fn();
    render(
      <>
        <input aria-label="Message" />
        <ChatCanvasPane
          mode="light"
          sessionId="s1"
          relativePath={null}
          loader={null}
          onClose={onClose}
        />
      </>
    );
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("renders Markdown with a source switch and re-reads it when the file changes", async () => {
    let body = "# Plan\n\nFirst draft";
    const loader: ArtifactPreviewLoader = {
      prepare: vi
        .fn()
        .mockResolvedValue({ previewId: "p1", kind: "text" as const, mimeType: "text/markdown" }),
      read: vi.fn().mockImplementation(async () => ({
        bytes: new TextEncoder().encode(body),
        mimeType: "text/markdown"
      })),
      close: vi.fn().mockResolvedValue(undefined)
    };
    const view = render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/plan.md"
        loader={loader}
        revision={1}
        onClose={() => {}}
      />
    );
    expect(await screen.findByRole("heading", { name: "Plan" })).toBeDefined();
    expect(screen.getByText("First draft")).toBeDefined();
    fireEvent.click(screen.getByRole("radio", { name: "Source" }));
    await waitFor(() => expect(document.querySelector("[data-canvas-source]")).not.toBeNull());
    fireEvent.click(screen.getByRole("radio", { name: "Preview" }));
    body = "# Plan\n\nSecond draft";
    view.rerender(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/plan.md"
        loader={loader}
        revision={2}
        onClose={() => {}}
      />
    );
    expect(await screen.findByText("Second draft")).toBeDefined();
  });

  it("pages a PDF through the runtime, window by window", async () => {
    const page = (n: number) => ({ page: n, src: `data:image/png;base64,${n}` });
    const renderPages = vi.fn(async (_path: string, pages: readonly number[] = []) => ({
      kind: "pages" as const,
      pages: 6,
      engine: "pdf",
      images: pages.map(page)
    }));
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="uploads/contract.pdf"
        loader={null}
        readers={{ pages: renderPages }}
        onClose={() => {}}
      />
    );
    expect(await screen.findByRole("img", { name: "Page 4" })).toBeDefined();
    expect(renderPages).toHaveBeenCalledWith("uploads/contract.pdf", [1, 2, 3, 4]);
    fireEvent.click(screen.getByRole("button", { name: "Show more pages (4 of 6)" }));
    expect(await screen.findByRole("img", { name: "Page 6" })).toBeDefined();
    expect(renderPages).toHaveBeenLastCalledWith("uploads/contract.pdf", [5, 6]);
    expect(screen.queryByRole("button", { name: /Show more pages/ })).toBeNull();
    expect(screen.getByText("6 pages")).toBeDefined();
  });

  it("shows CSV and spreadsheets as a table with a sheet switch", async () => {
    const readTable = vi.fn(async () => ({
      kind: "tables" as const,
      tables: [
        { name: "Kosten", columns: ["Posten", "Betrag"], rows: [["Miete", "1200"]], totalRows: 1 },
        { name: "Plan", columns: ["Monat"], rows: [["Januar"], ["Februar"]], totalRows: 2 }
      ]
    }));
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/budget.xlsx"
        loader={null}
        readers={{ table: readTable }}
        onClose={() => {}}
      />
    );
    expect(screen.getByText("Table")).toBeDefined();
    const kosten = await screen.findByRole("table", { name: "Kosten" });
    expect(within(kosten).getByRole("columnheader", { name: "Betrag" })).toBeDefined();
    expect(within(kosten).getByText("Miete")).toBeDefined();
    expect(screen.getByText("1 row · 2 columns")).toBeDefined();
    fireEvent.click(screen.getByRole("radio", { name: "Plan" }));
    const plan = await screen.findByRole("table", { name: "Plan" });
    expect(within(plan).getByText("Februar")).toBeDefined();
    expect(readTable).toHaveBeenCalledWith("artifacts/budget.xlsx");
  });

  it("toggles to what the agent changed in the file", async () => {
    const readChanges = vi.fn(async () => ({
      kind: "change" as const,
      change: {
        label: "Polish the plan",
        changedAt: null,
        created: false,
        comparedAsDocument: false,
        diff: "--- plan.md\n+++ plan.md\n@@ -1 +1 @@\n-Erster Entwurf\n+Zweiter Entwurf\n",
        additions: 1,
        deletions: 1,
        truncated: false
      }
    }));
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/plan.csv"
        loader={null}
        readers={{ table: async () => ({ kind: "error" as const, message: "x" }) }}
        readChanges={readChanges}
        onClose={() => {}}
      />
    );
    choose("What changed");
    const diff = await screen.findByLabelText("Diff");
    expect(within(diff).getByText("+Zweiter Entwurf")).toBeDefined();
    expect(screen.getByText("+1 −1 · Polish the plan")).toBeDefined();
    expect(readChanges).toHaveBeenCalledWith("artifacts/plan.csv");
    choose("Show the file");
    expect(screen.queryByLabelText("Diff")).toBeNull();
  });

  it("runs an HTML page live in the mokun-design frame and presents it full screen", async () => {
    const frame = {
      stage: vi.fn(async () => "mokun-design://localhost/tok/artifacts/deck/index.html"),
      release: vi.fn(async () => undefined)
    };
    const loader: ArtifactPreviewLoader = {
      prepare: vi.fn(),
      read: vi.fn(),
      close: vi.fn(),
      pages: { connectionId: "c1", frame }
    };
    const fullscreen = vi.fn();
    const onToggleExpanded = vi.fn();
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/deck/index.html"
        loader={loader}
        fullscreen={fullscreen}
        onToggleExpanded={onToggleExpanded}
        onClose={() => {}}
      />
    );
    await waitFor(() =>
      expect(frame.stage).toHaveBeenCalledWith("c1", "s1", "artifacts/deck/index.html")
    );
    const page = await waitFor(() => {
      const found = document.querySelector("iframe");
      expect(found).not.toBeNull();
      return found!;
    });
    expect(page.getAttribute("src")).toMatch(
      /^mokun-design:\/\/localhost\/tok\/artifacts\/deck\/index\.html/
    );
    expect(page.getAttribute("sandbox")).toBe("allow-scripts allow-modals allow-forms");
    // The bytes path is not used for a live page.
    expect(loader.prepare).not.toHaveBeenCalled();

    choose("Present");
    expect(fullscreen).toHaveBeenLastCalledWith(true);
    expect(onToggleExpanded).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(fullscreen).toHaveBeenLastCalledWith(false);
    expect(onToggleExpanded).toHaveBeenCalledTimes(2);
  });

  it("runs a working-folder page by its @fs ref and never probes it as a whiteboard", async () => {
    const frame = {
      stage: vi.fn(async () => "mokun-design://localhost/tok/%40fs/Users/me/site/index.html"),
      release: vi.fn(async () => undefined)
    };
    const loader: ArtifactPreviewLoader = {
      prepare: vi.fn(),
      read: vi.fn(),
      close: vi.fn(),
      pages: { connectionId: "c1", frame }
    };
    const whiteboard = {
      execute: vi.fn(),
      sendMessage: vi.fn(),
      reveal: vi.fn(),
      openExternal: vi.fn()
    };
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="/Users/me/site/index.html"
        loader={loader}
        whiteboard={whiteboard}
        onClose={() => {}}
      />
    );
    await waitFor(() =>
      expect(frame.stage).toHaveBeenCalledWith("c1", "s1", "@fs/Users/me/site/index.html")
    );
    await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
    expect(whiteboard.execute).not.toHaveBeenCalled();
  });

  it("Select hands a picked page element to Ask in chat and shows a refusal", async () => {
    const frame = {
      stage: vi.fn(async () => "mokun-design://localhost/tok/artifacts/site/index.html"),
      release: vi.fn(async () => undefined)
    };
    const askInChat = vi.fn(async () => "The element could not be referenced.");
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/site/index.html"
        loader={{
          prepare: vi.fn(),
          read: vi.fn(),
          close: vi.fn(),
          pages: { connectionId: "c1", frame }
        }}
        askInChat={askInChat}
        pageKind="repo.page"
        onClose={() => {}}
      />
    );
    const page = await waitFor(() => {
      const found = document.querySelector("iframe");
      expect(found).not.toBeNull();
      return found!;
    });
    const picked = {
      type: "picked",
      purpose: "reference",
      element: {
        tag: "h1",
        text: "Hello",
        attributes: {},
        rect: { x: 1, y: 2, width: 3, height: 4 },
        viewport: { width: 100, height: 100 },
        shadow: false,
        path: []
      },
      selector: "h1",
      label: "Heading"
    };
    const source = page.contentWindow!;
    // Without Select a pick is ignored.
    window.dispatchEvent(
      new MessageEvent("message", { data: { mokunDesignPreview: picked }, source })
    );
    expect(askInChat).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Select an element" }));
    expect(screen.getByRole("status").textContent).toContain("Esc cancels");
    window.dispatchEvent(
      new MessageEvent("message", { data: { mokunDesignPreview: picked }, source })
    );
    await waitFor(() =>
      expect(askInChat).toHaveBeenCalledWith(
        "artifacts/site/index.html",
        expect.objectContaining({ type: "picked", selector: "h1" }),
        undefined
      )
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "The element could not be referenced."
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("collects several elements with a modifier click, then asks for all of them from the chip", async () => {
    const frame = {
      stage: vi.fn(async () => "mokun-design://localhost/tok/artifacts/site/index.html"),
      release: vi.fn(async () => undefined)
    };
    const askInChat = vi.fn(async () => null);
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/site/index.html"
        loader={{
          prepare: vi.fn(),
          read: vi.fn(),
          close: vi.fn(),
          pages: { connectionId: "c1", frame }
        }}
        askInChat={askInChat}
        pageKind="repo.page"
        onClose={() => {}}
      />
    );
    const page = await waitFor(() => {
      const found = document.querySelector("iframe");
      expect(found).not.toBeNull();
      return found!;
    });
    const el = (tag: string) => ({
      tag,
      text: tag,
      attributes: {},
      rect: { x: 1, y: 2, width: 3, height: 4 },
      viewport: { width: 100, height: 100 },
      shadow: false,
      path: []
    });
    const send = (data: unknown) =>
      act(async () => {
        window.dispatchEvent(
          new MessageEvent("message", {
            data: { mokunDesignPreview: data },
            source: page.contentWindow!
          })
        );
      });
    fireEvent.click(screen.getByRole("button", { name: "Select an element" }));
    await send({
      type: "picked",
      purpose: "reference",
      element: el("h1"),
      selector: "h1",
      label: "h1",
      elements: [el("h1")],
      collecting: true
    });
    await send({
      type: "picked",
      purpose: "reference",
      element: el("h1"),
      selector: "h1",
      label: "h1",
      elements: [el("h1"), el("p")],
      collecting: true
    });
    await screen.findByText("2 elements");
    expect(askInChat).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Ask in chat" }));
    await waitFor(() =>
      expect(askInChat).toHaveBeenCalledWith(
        "artifacts/site/index.html",
        expect.objectContaining({ elements: [el("h1"), el("p")] }),
        undefined
      )
    );
    await waitFor(() => expect(screen.queryByText("2 elements")).toBeNull());
  });

  it("marks a page the design system left behind with a Styles changed pill that lists what changed", () => {
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/site/index.html"
        loader={null}
        pageTools={{
          exportArtifact: async () => null,
          draft: null,
          units: [
            {
              sessionId: "s1",
              unit: "artifacts/site",
              modifiedAt: 1,
              pages: [
                {
                  sessionId: "s1",
                  ref: "artifacts/site/index.html",
                  absolutePath: "/x/index.html",
                  modifiedAt: 1,
                  drift: { components: ["Hero"], tokens: ["--accent"] }
                }
              ]
            }
          ]
        }}
        onClose={() => {}}
      />
    );
    const badge = screen.getByText("Styles changed");
    expect(badge.getAttribute("title")).toContain("Hero");
    expect(badge.getAttribute("title")).toContain("--accent");
  });

  it("offers Present only for HTML pages", () => {
    render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="artifacts/notes.md"
        loader={{
          prepare: vi.fn().mockReturnValue(new Promise(() => {})),
          read: vi.fn(),
          close: vi.fn(),
          pages: { connectionId: "c1", frame: { stage: vi.fn(), release: vi.fn() } }
        }}
        onClose={() => {}}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByRole("menuitem", { name: "Present" })).toBeNull();
  });

  it("streams a recording through a staged URL and jumps to transcript lines", async () => {
    const stream = {
      stage: vi.fn().mockResolvedValue("mokun-media://localhost/abc"),
      release: vi.fn().mockResolvedValue(undefined)
    };
    const readTranscript = vi.fn(async () => ({
      kind: "transcript" as const,
      locale: "de-DE",
      lines: [
        { seconds: 0, text: "Willkommen." },
        { seconds: 83, text: "Umsatz plus zwölf Prozent." }
      ]
    }));
    const view = render(
      <ChatCanvasPane
        mode="light"
        sessionId="s1"
        relativePath="uploads/meeting.m4a"
        diskPath="/data/chats/s1/uploads/meeting.m4a"
        loader={null}
        mediaStream={stream}
        readers={{ transcript: readTranscript }}
        onClose={() => {}}
      />
    );
    const player = (await screen.findByLabelText("Recording")) as HTMLAudioElement;
    expect(player.tagName).toBe("AUDIO");
    expect(player.getAttribute("src")).toBe("mokun-media://localhost/abc");
    expect(stream.stage).toHaveBeenCalledWith("/data/chats/s1/uploads/meeting.m4a");
    expect(screen.getByText("Audio")).toBeDefined();
    fireEvent.click(await screen.findByRole("button", { name: /Umsatz plus zwölf Prozent/ }));
    expect(player.currentTime).toBe(83);
    view.unmount();
    expect(stream.release).toHaveBeenCalledWith("mokun-media://localhost/abc");
  });
});
