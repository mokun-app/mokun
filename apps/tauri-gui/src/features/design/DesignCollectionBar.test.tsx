// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignCollectionBar, type DesignCollectionBarProps } from "./DesignCollectionBar.js";

const fitted = { left: 20, top: 10, width: 800, height: 600 };

function renderBar(over: Partial<DesignCollectionBarProps> = {}) {
  const props: DesignCollectionBarProps = {
    mode: "light",
    count: 3,
    quickEdit: vi.fn(async (): Promise<string | null> => null),
    cancel: vi.fn(),
    placement: { fitted },
    ...over
  };
  render(<DesignCollectionBar {...props} />);
  return props;
}

const barOf = (): HTMLElement => screen.getByRole("toolbar", { name: "3 elements" });

describe("DesignCollectionBar", () => {
  it("counts the elements, takes the sentence for all of them and drops them with the x", async () => {
    const props = renderBar();
    expect(barOf().textContent).toContain("3 elements");
    const field = screen.getByLabelText("Mokun: what should change?");
    fireEvent.change(field, { target: { value: "same size" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(props.quickEdit).toHaveBeenCalledWith("same size"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(props.cancel).toHaveBeenCalledOnce();
  });

  it("sits above the box the page reported, above it", () => {
    renderBar({
      placement: {
        fitted,
        rect: { x: 100, y: 300, width: 50, height: 20 },
        viewport: { width: 800, height: 600 }
      }
    });
    expect(Number.parseFloat(barOf().style.left)).toBe(fitted.left + 100);
    expect(Number.parseFloat(barOf().style.top)).toBeLessThan(fitted.top + 300);
  });

  it("falls back to the bottom centre without a reported box", () => {
    renderBar();
    expect(Number.parseFloat(barOf().style.top)).toBeGreaterThan(fitted.top + fitted.height / 2);
  });

  it("drops the collection on Escape from inside the bar", () => {
    const props = renderBar();
    fireEvent.keyDown(barOf(), { key: "Escape" });
    expect(props.cancel).toHaveBeenCalledOnce();
  });
});
