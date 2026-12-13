// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PhosphorGlyph } from "./PhosphorGlyph.js";

describe("PhosphorGlyph", () => {
  it("keeps the token-sized layout box while applying shared optical scaling", () => {
    render(
      <span aria-label="icon">
        <PhosphorGlyph id="gear" size={12} />
      </span>
    );
    const glyph = screen.getByLabelText("icon").firstElementChild as HTMLElement;
    expect(glyph.style.width).toBe("12px");
    expect(glyph.style.height).toBe("12px");
    expect(glyph.style.transform).toBe("scale(1.08)");
  });
});
