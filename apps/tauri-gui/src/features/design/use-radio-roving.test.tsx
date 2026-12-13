// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { useState, type JSX } from "react";
import { describe, expect, it } from "vitest";
import { radioTarget, useRadioRoving } from "./use-radio-roving.js";

function Group(props: { selectOnMove: boolean }): JSX.Element {
  const [value, setValue] = useState("b");
  const roving = useRadioRoving<HTMLDivElement>(props.selectOnMove);
  return (
    <div role="radiogroup" aria-label="Kinds" ref={roving.ref} onKeyDown={roving.onKeyDown}>
      {["a", "b", "c"].map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          onClick={() => setValue(id)}
        >
          {id}
        </button>
      ))}
    </div>
  );
}

describe("useRadioRoving", () => {
  it("wraps around and jumps to the ends", () => {
    expect(radioTarget(2, 3, "ArrowRight")).toBe(0);
    expect(radioTarget(0, 3, "ArrowUp")).toBe(2);
    expect(radioTarget(1, 3, "End")).toBe(2);
    expect(radioTarget(1, 3, "Home")).toBe(0);
    expect(radioTarget(1, 3, "x")).toBe(null);
    expect(radioTarget(0, 0, "ArrowDown")).toBe(null);
  });

  it("makes the checked radio the one Tab stop and picks on arrow keys", () => {
    render(<Group selectOnMove />);
    const [a, b, c] = ["a", "b", "c"].map((name) => screen.getByRole("radio", { name }));
    expect([a!.tabIndex, b!.tabIndex, c!.tabIndex]).toEqual([-1, 0, -1]);
    b!.focus();
    fireEvent.keyDown(b!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(c);
    expect(c!.getAttribute("aria-checked")).toBe("true");
    expect([a!.tabIndex, b!.tabIndex, c!.tabIndex]).toEqual([-1, -1, 0]);
  });

  it("only moves the focus in a long grid", () => {
    render(<Group selectOnMove={false} />);
    const [a, b] = ["a", "b"].map((name) => screen.getByRole("radio", { name }));
    b!.focus();
    fireEvent.keyDown(b!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(a);
    expect(a!.getAttribute("aria-checked")).toBe("false");
    expect(b!.getAttribute("aria-checked")).toBe("true");
  });
});
