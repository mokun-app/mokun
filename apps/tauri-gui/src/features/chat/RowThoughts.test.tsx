// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RowThoughts } from "./RowThoughts.js";

describe("RowThoughts", () => {
  it("heads the carried text with the standalone thought row's label and glyph", () => {
    const { container } = render(
      <RowThoughts mode="light" text="Check the docs first." uiSize={13} />
    );
    const header = container.querySelector('[data-role="row-thoughts-header"]');
    expect(header?.textContent).toContain("Thought");
    expect(header?.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByText("Check the docs first.")).toBeTruthy();
  });
});
