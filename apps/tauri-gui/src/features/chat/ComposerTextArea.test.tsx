// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ComposerTextArea, fieldHeightBounds, showsExpandToggle } from "./ComposerTextArea.js";

afterEach(() => vi.restoreAllMocks());

function field(value: string) {
  return (
    <ComposerTextArea
      mode="light"
      value={value}
      placeholder="Ask"
      fontSize={14}
      disabled={false}
      onChange={() => {}}
      onKeyDown={() => {}}
    />
  );
}

describe("fieldHeightBounds", () => {
  it("grows to 40 % of the window, and takes 60 % once expanded (Swift ComposerLayoutBudget)", () => {
    expect(fieldHeightBounds(1000, false)).toEqual({ min: null, max: 400 });
    expect(fieldHeightBounds(1000, true)).toEqual({ min: 600, max: 600 });
    // A short window still gets a usable field.
    expect(fieldHeightBounds(200, false)).toEqual({ min: null, max: 120 });
  });
});

describe("showsExpandToggle", () => {
  it("offers the toggle from about five lines on and keeps it while expanded", () => {
    expect(showsExpandToggle(90, false)).toBe(false);
    expect(showsExpandToggle(112, false)).toBe(true);
    expect(showsExpandToggle(40, true)).toBe(true);
  });
});

describe("ComposerTextArea growth", () => {
  it("offers no expand toggle while the text fits", () => {
    render(field("short"));
    expect(screen.queryByRole("button", { name: /editor/ })).toBeNull();
  });

  it("offers the toggle once the text outgrows the field and raises the ceiling", () => {
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(2000);
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(1000);
    render(field("a very long prompt"));
    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    expect(box.style.height).toBe("400px");
    const toggle = screen.getByRole("button", { name: "Expand editor" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(box.style.height).toBe("600px");
    expect(
      screen.getByRole("button", { name: "Collapse editor" }).getAttribute("aria-pressed")
    ).toBe("true");
  });
});
