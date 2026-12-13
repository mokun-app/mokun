// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { PageSkeleton } from "./PageSkeleton.js";

describe("PageSkeleton", () => {
  it("is a centered status with the caption and a card capped at 520px", () => {
    render(<PageSkeleton mode="light" caption="Rendering pages" />);
    const status = screen.getByRole("status", { name: "Rendering pages" });
    expect(status.style.justifyContent).toBe("center");
    expect(status.style.alignItems).toBe("center");
    expect(screen.getByText("Rendering pages")).toBeDefined();
    const card = status.firstElementChild as HTMLElement;
    expect(card.style.maxWidth).toBe("520px");
    expect(card.querySelectorAll(".cx-skeleton").length).toBe(7);
  });
});
