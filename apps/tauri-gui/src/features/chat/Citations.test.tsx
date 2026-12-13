// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { Citations } from "./Citations.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";

const bridge = vi.hoisted(() => ({
  openExternalUrl: vi.fn(async (_url: string) => undefined),
  openManagedPath: vi.fn(async (_path: string, _reveal?: boolean) => undefined)
}));

vi.mock("../../infrastructure/tauri/desktop-bridge.js", () => ({
  desktopBridgeAvailable: () => true,
  openExternalUrl: bridge.openExternalUrl,
  openManagedPath: bridge.openManagedPath
}));

beforeEach(() => {
  bridge.openExternalUrl.mockClear();
  bridge.openManagedPath.mockClear();
});

const PDF_URL = "file:///ws/uploads/q3-chat/Q3%20Report.pdf#page=3";

describe("Citations", () => {
  it("renders domain chips with safe hrefs and a hover card with title/snippet", () => {
    render(
      <Citations
        mode="light"
        citations={[
          { url: "https://www.example.com/docs", title: "Docs", snippet: "A snippet" },
          { url: "https://blog.example.org/p" }
        ]}
      />
    );
    // Swift chip semantics: numbered domain capsule, safe link target.
    const anchors = screen.getAllByRole("link");
    expect(anchors[0]?.getAttribute("href")).toBe("https://www.example.com/docs");
    expect(anchors[0]?.getAttribute("aria-label")).toBe("Open source example.com");
    expect(anchors[0]?.getAttribute("rel")).toContain("noreferrer");
    expect(screen.getByText("blog.example.org")).toBeDefined();
    // Hover card appears with the title.
    fireEvent.mouseEnter(anchors[0] as Element);
    expect(screen.getByText("Docs")).toBeDefined();
    expect(screen.getByText("A snippet")).toBeDefined();
  });

  it("drops unsafe urls and renders nothing when empty", () => {
    const { container } = render(
      <Citations mode="dark" citations={[{ url: "javascript:alert(1)", title: "X" }]} />
    );
    expect(container.textContent).toBe("");
    const { container: empty } = render(<Citations mode="dark" citations={[]} />);
    expect(empty.textContent).toBe("");
  });

  it("opens attachment file citations through the managed-path opener", () => {
    render(
      <Citations
        mode="light"
        citations={[
          { url: "https://example.com/a" },
          { url: PDF_URL, title: "Q3 Report.pdf · 3", snippet: "Revenue grew 12%." }
        ]}
      />
    );
    const file = screen.getByRole("link", { name: "Open source Q3 Report.pdf" });
    fireEvent.click(file);
    expect(bridge.openManagedPath).toHaveBeenCalledWith("/ws/uploads/q3-chat/Q3 Report.pdf");
    expect(bridge.openExternalUrl).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("link", { name: "Open source example.com" }));
    expect(bridge.openExternalUrl).toHaveBeenCalledWith("https://example.com/a");
    expect(bridge.openManagedPath).toHaveBeenCalledTimes(1);
  });

  it("renders attested inline file citations as chips that open natively", () => {
    render(
      <MarkdownRenderer
        mode="light"
        text={`Revenue grew 12% [1](<${PDF_URL}>). Stray [x](<file:///etc/passwd>).`}
        citations={[{ url: PDF_URL }]}
      />
    );
    const chip = screen.getByRole("link", { name: "Source 1" });
    fireEvent.click(chip);
    expect(bridge.openManagedPath).toHaveBeenCalledWith("/ws/uploads/q3-chat/Q3 Report.pdf");
    // A file link that is not one of the turn's sources stays plain text.
    expect(screen.queryByRole("link", { name: "x" })).toBeNull();
    expect(screen.getByText(/Stray x/)).toBeDefined();
  });
});
