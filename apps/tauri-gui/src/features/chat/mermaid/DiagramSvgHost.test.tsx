// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { DiagramSvgHost } from "./DiagramSvgHost.js";

const SVG =
  '<svg viewBox="0 0 40 20" width="100%" height="100%"><style>.node{fill:red}</style><g class="node" id="arrow"/></svg>';

describe("DiagramSvgHost", () => {
  it("keeps the diagram, its style and its ids out of the document", () => {
    const { container } = render(
      <div>
        <span className="node" id="arrow" />
        <DiagramSvgHost svg={SVG} width={80} height={40} />
      </div>
    );
    const host = container.querySelector("[data-diagram-svg]") as HTMLElement;
    expect(host.style.width).toBe("80px");
    expect(host.style.height).toBe("40px");
    expect(host.shadowRoot?.querySelector("svg")).not.toBeNull();
    expect(host.shadowRoot?.querySelector("style")).not.toBeNull();
    expect(document.querySelector("svg")).toBeNull();
    expect(document.querySelector("style")).toBeNull();
    expect(document.querySelectorAll("#arrow")).toHaveLength(1);
    expect(document.querySelector("#arrow")?.tagName).toBe("SPAN");
  });

  it("replaces the drawing when the markup changes", () => {
    const { container, rerender } = render(<DiagramSvgHost svg={SVG} width={80} height={40} />);
    rerender(
      <DiagramSvgHost svg={'<svg viewBox="0 0 4 4"><g id="b"/></svg>'} width={10} height={10} />
    );
    const host = container.querySelector("[data-diagram-svg]") as HTMLElement;
    expect(host.shadowRoot?.querySelector("#b")).not.toBeNull();
    expect(host.shadowRoot?.querySelector("style")).toBeNull();
  });
});
