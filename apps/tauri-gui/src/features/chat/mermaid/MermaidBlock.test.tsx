// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MermaidBlock } from "./MermaidBlock.js";

const mermaid = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(async (id: string, code: string) => {
    if (code.includes("bogus")) throw new Error("bad diagram");
    return {
      svg: `<svg id="${id}" width="100%" viewBox="0 0 640 300" style="max-width: 640px"><style>#${id} .node{fill:#fff}</style><g class="node"><rect width="5"/></g></svg>`
    };
  })
}));
vi.mock("mermaid", () => ({ default: mermaid }));

/** The drawn SVG lives in the host's shadow root, never in the document. */
function drawnSvg(root: ParentNode = document): SVGElement | null {
  const hosts = [...root.querySelectorAll<HTMLElement>("[data-diagram-svg]")];
  return hosts.map((host) => host.shadowRoot?.querySelector("svg") ?? null).find(Boolean) ?? null;
}

beforeEach(() => {
  mermaid.render.mockClear();
});

describe("MermaidBlock", () => {
  it("draws the diagram at its viewBox size, without a title bar", async () => {
    render(<MermaidBlock mode="light" code="graph TD; A-->B" />);
    await waitFor(() => expect(drawnSvg()).not.toBeNull());
    const svg = drawnSvg() as SVGElement;
    expect(document.querySelector("[data-diagram] svg")).toBeNull();
    expect(svg.getAttribute("width")).toBe("100%");
    expect(svg.getAttribute("style")).not.toContain("max-width");
    const box = document.querySelector("[data-diagram-svg]") as HTMLElement;
    expect(box.style.width).toBe("640px");
    expect(box.style.height).toBe("300px");
    expect(screen.queryByText("Mermaid")).toBeNull();
  });

  it("shows the source and one muted line when the diagram cannot be drawn", async () => {
    render(<MermaidBlock mode="dark" code="bogus diagram !!!" />);
    expect(await screen.findByText("This diagram could not be drawn.")).toBeDefined();
    expect(screen.getByText("bogus diagram !!!")).toBeDefined();
    expect(document.querySelector("[data-diagram]")).toBeNull();
  });

  it("shows a remounted diagram on the first render, without rendering again", async () => {
    const { unmount } = render(<MermaidBlock mode="light" code="graph LR; X-->Y" />);
    await waitFor(() => expect(drawnSvg()).not.toBeNull());
    const renders = mermaid.render.mock.calls.length;
    unmount();
    render(<MermaidBlock mode="light" code="graph LR; X-->Y" />);
    expect(drawnSvg()).not.toBeNull();
    expect(mermaid.render.mock.calls.length).toBe(renders);
  });

  it("toggles to the code view and copies the source", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    render(<MermaidBlock mode="light" code={"graph TD\n  A-->B\n"} />);
    await waitFor(() => expect(drawnSvg()).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Copy diagram source" }));
    expect(writeText).toHaveBeenCalledWith("graph TD\n  A-->B");
    fireEvent.click(screen.getByRole("button", { name: "Show code" }));
    expect(drawnSvg()).toBeNull();
    expect(screen.getByText(/A-->B/)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Show diagram" }));
    expect(drawnSvg()).not.toBeNull();
  });

  it("offers export and the viewer, and the viewer closes on Escape", async () => {
    render(<MermaidBlock mode="light" code="graph TD; V-->W" />);
    await waitFor(() => expect(drawnSvg()).not.toBeNull());
    expect(screen.getByRole("button", { name: "Export diagram" })).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Open in viewer" }));
    const viewer = await screen.findByRole("dialog", { name: "Diagram viewer" });
    expect(drawnSvg(viewer)).not.toBeNull();
    expect(screen.getByRole("button", { name: "Zoom in" })).toBeDefined();
    fireEvent.keyDown(viewer, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("zooms with the keyboard inside the viewer", async () => {
    render(<MermaidBlock mode="light" code="graph TD; K-->L" />);
    await waitFor(() => expect(drawnSvg()).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Open in viewer" }));
    const dialog = await screen.findByRole("dialog", { name: "Diagram viewer" });
    const viewport = dialog.querySelector("[data-diagram-viewport]") as HTMLElement;
    fireEvent.click(screen.getByRole("button", { name: "100 %" }));
    expect(screen.getByText("100 %", { selector: "span" })).toBeDefined();
    fireEvent.keyDown(viewport, { key: "+" });
    expect(screen.getByText("125 %")).toBeDefined();
    fireEvent.keyDown(viewport, { key: "-" });
    fireEvent.keyDown(viewport, { key: "-" });
    expect(screen.getByText("80 %")).toBeDefined();
  });
});
