// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MarkdownRenderer } from "./MarkdownRenderer.js";
import { MathBlock } from "./MathBlock.js";

vi.mock("mermaid", () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async (id: string, code: string) => {
      if (code.includes("bogus")) throw new Error("bad diagram");
      return {
        svg: `<svg id="${id}" width="100%" viewBox="0 0 120 80" style="max-width: 120px"><g><rect width="5"/></g></svg>`
      };
    })
  }
}));

describe("MathBlock", () => {
  it("renders KaTeX output and falls back on errors", async () => {
    const { unmount } = render(<MathBlock mode="light" tex="\\frac{1}{2}" />);
    await waitFor(() =>
      expect(document.querySelector('[data-math="katex"] .katex')).not.toBeNull()
    );
    unmount();
    render(<MathBlock mode="light" tex="\\notacommand{" />);
    expect(await screen.findByText(/could not render/)).toBeDefined();
  });
});

describe("MarkdownRenderer executable fences", () => {
  it("executes diagram and math fences instead of plain code", async () => {
    render(
      <MarkdownRenderer mode="light" text={"```mermaid\ngraph TD\n```\n\n```tex\n\\frac12\n```"} />
    );
    await waitFor(() => expect(document.querySelector("[data-diagram]")).not.toBeNull());
    await waitFor(() => expect(document.querySelector('[data-math="katex"]')).not.toBeNull());
  });

  it("renders HTML fences with Preview/Code chrome", () => {
    render(<MarkdownRenderer mode="light" text={"```html\n<div>Hello</div>\n```"} />);
    expect(screen.getByText("HTML")).toBeDefined();
    expect(screen.getByRole("button", { name: "Render HTML" })).toBeDefined();
    expect(screen.getByText("<div>Hello</div>")).toBeDefined();
  });
});
