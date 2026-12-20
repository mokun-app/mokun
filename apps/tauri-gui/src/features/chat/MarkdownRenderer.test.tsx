// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import { StepImageHostProvider } from "./step-image-host.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { FileLinkOpenerContext } from "./markdown-file-link.js";

describe("MarkdownRenderer", () => {
  it("renders blocks, code, tables, and quotes", () => {
    render(
      <MarkdownRenderer
        mode="light"
        text={
          "# Title\n\nSome **bold** text.\n\n```python\nprint(1)\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n> quoted"
        }
      />
    );
    expect(screen.getByText("Title")).toBeDefined();
    expect(screen.getByText("bold")).toBeDefined();
    expect(screen.getByText("print(1)")).toBeDefined();
    expect(screen.getByText("python")).toBeDefined();
    expect(screen.getByText("quoted")).toBeDefined();
    expect(screen.getByText("1")).toBeDefined();
  });

  it("keeps raw HTML inert and strips event handlers", () => {
    const { container } = render(
      <MarkdownRenderer
        mode="dark"
        text={'<script>alert(1)</script>\n\n<img src="x" onerror="alert(1)" />'}
      />
    );
    expect(container.querySelector("script")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("unwraps unsafe links and gates images by policy", () => {
    render(
      <MarkdownRenderer
        mode="light"
        text={
          "[evil](javascript:alert(1))\n\n[ok](https://example.com)\n\n![alt](https://example.com/a.png)\n\n![](/tmp/a.png)"
        }
      />
    );
    expect(screen.getByText("evil").tagName).not.toBe("A");
    const ok = screen.getByText("ok");
    expect(ok.tagName).toBe("A");
    expect(ok.getAttribute("rel")).toContain("noreferrer");
    const img = screen.getByAltText("alt") as HTMLImageElement;
    expect(img.src).toBe("https://example.com/a.png");
    expect(screen.getByText("/tmp/a.png")).toBeDefined();
  });

  it("keeps plain code fences as labeled source", () => {
    render(<MarkdownRenderer mode="light" text={"```python\nprint(1)\n```"} />);
    expect(screen.getByText("python")).toBeDefined();
    expect(screen.getByText("print(1)")).toBeDefined();
  });

  it("renders disabled task-list checkboxes", () => {
    render(<MarkdownRenderer mode="light" text={"- [x] done\n- [ ] todo"} />);
    const boxes = screen.getAllByLabelText("Task item");
    expect(boxes).toHaveLength(2);
    for (const box of boxes) {
      expect((box as HTMLInputElement).disabled).toBe(true);
    }
  });
});

describe("MarkdownRenderer Swift block chrome", () => {
  it("paints accent list markers, nests child lists, and honors ordered start", () => {
    const { container } = render(
      <MarkdownRenderer mode="light" fontSize={18} text={"3. three\n4. four\n\n- a\n  - nested"} />
    );
    const markers = [...container.querySelectorAll('[data-role="list-marker"]')].map(
      (node) => node.textContent
    );
    expect(markers).toEqual(["3.", "4.", "•", "•"]);
    const nested = container.querySelector('ul[data-list="bullet"] ul[data-list="bullet"]');
    expect(nested?.textContent?.trim()).toBe("•nested");
  });

  it("inserts a section divider before h2 after prose, not after a rule", () => {
    const { container } = render(
      <MarkdownRenderer mode="light" text={"intro\n\n## One\n\ntext\n\n---\n\n## Two"} />
    );
    expect(container.querySelectorAll('[data-role="section-divider"]')).toHaveLength(1);
    expect(container.querySelectorAll("hr")).toHaveLength(1);
  });

  it("renders tables as an ARIA grid with a Swift column plan", () => {
    render(
      <MarkdownRenderer
        mode="dark"
        fontSize={18}
        text={"| File | Note |\n|---|---|\n| `src/a.ts` | entry |\n| src/b.ts | helpers |"}
      />
    );
    const table = screen.getByRole("table");
    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
    expect(screen.getAllByRole("cell")).toHaveLength(4);
    const firstRow = table.querySelector('[role="row"]') as HTMLElement;
    expect(firstRow.style.gridTemplateColumns).toContain("minmax(");
  });

  it("scales prose with the chat font size", () => {
    const { container } = render(<MarkdownRenderer mode="light" fontSize={18} text="Hello" />);
    const root = container.querySelector('[data-role="markdown"]') as HTMLElement;
    expect(root.style.fontSize).toBe("18px");
    expect(root.style.lineHeight).toBe("28.89px");
  });

  it("renders footnotes as superscripts plus a trailing Footnotes block", () => {
    const { container } = render(
      <MarkdownRenderer mode="light" text={"Claim[^a] stands.\n\n[^a]: Source with **emphasis**"} />
    );
    expect(screen.getByText("Claim¹ stands.")).toBeDefined();
    const block = screen.getByRole("region", { name: "Footnotes" });
    expect(block.textContent).toContain("Source with emphasis");
    expect(container.querySelector("[data-footnotes]")).toBeNull();
  });

  it("makes answer file links clickable through the opener in context", () => {
    const open = vi.fn();
    const pdf = "file:///ws/uploads/Q3%20Report.pdf#page=3";
    render(
      <FileLinkOpenerContext.Provider value={open}>
        <MarkdownRenderer
          mode="light"
          text={
            "See [`src/app.ts:42`](file:///ws/src/app.ts#L42) and " +
            `[notes](<file:///ws/My%20Notes.md>), source [1](<${pdf}>).`
          }
          citations={[{ url: pdf }]}
        />
      </FileLinkOpenerContext.Provider>
    );
    const link = screen.getByRole("link", { name: "src/app.ts:42" });
    expect(link.getAttribute("data-role")).toBe("file-link");
    expect(link.getAttribute("title")).toBe("/ws/src/app.ts");
    fireEvent.click(link);
    expect(open).toHaveBeenLastCalledWith("file:///ws/src/app.ts#L42");
    fireEvent.click(screen.getByRole("link", { name: "notes" }));
    expect(open).toHaveBeenLastCalledWith("file:///ws/My%20Notes.md");
    // Attested citations keep their chip and never reach the file opener.
    expect(screen.getByRole("link", { name: "Source 1" }).getAttribute("data-role")).toBe(
      "citation-chip"
    );
    expect(open).toHaveBeenCalledTimes(2);
  });

  it("hands a Settings pane link to the opener in context", () => {
    const open = vi.fn();
    render(
      <FileLinkOpenerContext.Provider value={open}>
        <MarkdownRenderer
          mode="light"
          text="Open [Providers](mokun://settings/providers) or [this](mokun://agent/run?name=a)."
        />
      </FileLinkOpenerContext.Provider>
    );
    fireEvent.click(screen.getByRole("link", { name: "Providers" }));
    expect(open).toHaveBeenLastCalledWith("mokun://settings/providers");
    expect(screen.queryByRole("link", { name: "this" })).toBeNull();
  });

  it("keeps file links as plain text without an opener", () => {
    render(<MarkdownRenderer mode="light" text="See [notes](file:///ws/notes.md) here." />);
    expect(screen.queryByRole("link", { name: "notes" })).toBeNull();
    expect(screen.getByText(/See notes here/)).toBeDefined();
  });

  describe("local answer images", () => {
    const text = "![Landing page](file:///work/demo/shot.png)";

    it("loads the picture through the step image host", async () => {
      const loader: ArtifactPreviewLoader = {
        prepare: vi.fn(async (sessionId: string, relativePath: string) => ({
          previewId: "p1",
          sessionId,
          relativePath,
          mimeType: "image/png",
          kind: "image" as const,
          byteLength: 4
        })),
        read: async (handle) => ({
          mimeType: handle.mimeType,
          kind: handle.kind,
          bytes: new Uint8Array([1, 2, 3, 4])
        }),
        close: vi.fn(async () => undefined)
      };
      render(
        <StepImageHostProvider loader={loader} sessionId="s-1" workspaceRoot={null}>
          <MarkdownRenderer mode="light" text={text} />
        </StepImageHostProvider>
      );
      await waitFor(() =>
        expect(document.querySelector('[data-role="step-image"]')).not.toBeNull()
      );
      expect(loader.prepare).toHaveBeenCalledWith("s-1", "/work/demo/shot.png");
    });

    it("keeps the caption without a host and when the load fails", async () => {
      const { unmount } = render(<MarkdownRenderer mode="light" text={text} />);
      expect(screen.getByText("Landing page")).toBeDefined();
      unmount();
      const loader: ArtifactPreviewLoader = {
        prepare: async () => {
          throw new Error("gone");
        },
        read: async () => {
          throw new Error("gone");
        },
        close: async () => undefined
      };
      render(
        <StepImageHostProvider loader={loader} sessionId="s-1" workspaceRoot={null}>
          <MarkdownRenderer mode="light" text={text} />
        </StepImageHostProvider>
      );
      await waitFor(() => expect(screen.getByText("Landing page")).toBeDefined());
      expect(document.querySelector("img")).toBeNull();
    });
  });
});
