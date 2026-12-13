// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { SearchField, TextArea, TextField } from "./TextField.js";

describe("text field primitives", () => {
  it("sizes a field 28 / 32 / 40 like Swift mokunTextFieldChrome", () => {
    render(
      <>
        <TextField mode="light" size="compact" aria-label="c" />
        <TextField mode="light" aria-label="r" />
        <TextField mode="light" size="large" aria-label="l" />
      </>
    );
    expect(screen.getByLabelText("c").style.height).toBe("28px");
    expect(screen.getByLabelText("r").style.height).toBe("32px");
    expect(screen.getByLabelText("l").style.height).toBe("40px");
  });

  it("forwards ref, handlers and a style override", () => {
    const ref = createRef<HTMLInputElement>();
    const onKeyDown = vi.fn();
    render(
      <TextField
        mode="dark"
        ref={ref}
        onKeyDown={onKeyDown}
        style={{ width: 120 }}
        aria-label="f"
      />
    );
    fireEvent.keyDown(screen.getByLabelText("f"), { key: "Enter" });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
    expect(ref.current).toBe(screen.getByLabelText("f"));
    expect(ref.current?.style.width).toBe("120px");
  });

  it("makes a text area grow from the size's minimum height", () => {
    render(<TextArea mode="light" size="large" aria-label="t" />);
    expect(screen.getByLabelText("t").style.minHeight).toBe("40px");
  });

  it("shows the clear button only while the search has text", () => {
    const onClear = vi.fn();
    const props = { mode: "light", onChange: () => {}, onClear } as const;
    const { rerender } = render(<SearchField {...props} value="" aria-label="s" />);
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    rerender(<SearchField {...props} value="abc" aria-label="s" />);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});
