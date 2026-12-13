// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import { PRESENTATION_ICONS } from "../../domain/presentation.js";
import { Icon, resolveIconId } from "./Icon.js";

describe("Icon", () => {
  it("renders a distinct glyph for every semantic icon id", () => {
    for (const id of PRESENTATION_ICONS) {
      const { container, unmount } = render(<Icon id={id} />);
      const glyph = container.querySelector("[data-icon]");
      expect(glyph?.getAttribute("data-icon")).toBe(id);
      expect(glyph?.getAttribute("aria-hidden")).toBe("true");
      unmount();
    }
  });

  it("falls back novel ids to tool and honors size", () => {
    expect(resolveIconId("future-icon")).toBe("tool");
    const { container } = render(<Icon id="future-icon" size={22} />);
    const glyph = container.querySelector("[data-icon]");
    expect(glyph?.getAttribute("data-icon")).toBe("tool");
    expect(glyph?.getAttribute("data-size")).toBe("22");
  });
});
