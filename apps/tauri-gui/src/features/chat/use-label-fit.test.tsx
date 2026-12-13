// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { useLabelFit } from "./use-label-fit.js";

afterEach(cleanup);

function Strip({ available }: { available: number }) {
  const fit = useLabelFit<HTMLDivElement>(available);
  return (
    <div ref={fit.ref} data-testid="strip" data-compact={String(fit.compact)}>
      labels
    </div>
  );
}

function withNaturalWidth(width: number, run: () => void): void {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", { configurable: true, value: width });
  try {
    run();
  } finally {
    if (original) Object.defineProperty(HTMLElement.prototype, "scrollWidth", original);
    else delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
  }
}

describe("useLabelFit", () => {
  it("folds to icons once the labelled strip is wider than the room, and unfolds when it grows", () => {
    withNaturalWidth(300, () => {
      const { rerender } = render(<Strip available={200} />);
      expect(screen.getByTestId("strip").dataset.compact).toBe("true");
      rerender(<Strip available={320} />);
      expect(screen.getByTestId("strip").dataset.compact).toBe("false");
    });
  });

  it("stays labelled while the room is unknown", () => {
    withNaturalWidth(300, () => {
      render(<Strip available={0} />);
      expect(screen.getByTestId("strip").dataset.compact).toBe("false");
    });
  });
});
