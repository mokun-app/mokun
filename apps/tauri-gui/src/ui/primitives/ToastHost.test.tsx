// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { dismissToast, showToast } from "../../application/toast-store.js";
import { transientMs } from "../theme/tokens.js";
import { InlineError } from "./InlineError.js";
import { ToastHost } from "./ToastHost.js";

afterEach(() => {
  act(() => dismissToast());
  vi.useRealTimers();
});

describe("ToastHost", () => {
  it("leaves after the plain timing and after the longer one with an action", () => {
    vi.useFakeTimers();
    render(<ToastHost mode="light" />);
    act(() => showToast("Saved", { isError: false }));
    expect(screen.getByRole("status").textContent).toContain("Saved");
    act(() => vi.advanceTimersByTime(transientMs.toast));
    expect(screen.queryByRole("status")).toBeNull();

    const run = vi.fn();
    act(() => showToast("Deleted", { isError: false, action: { title: "Undo", run } }));
    act(() => vi.advanceTimersByTime(transientMs.toast));
    act(() => screen.getByRole("button", { name: "Undo" }).click());
    expect(run).toHaveBeenCalledOnce();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("announces an error toast as an alert", () => {
    render(<ToastHost mode="dark" />);
    act(() => showToast("Failed", { isError: true }));
    expect(screen.getByRole("alert").textContent).toContain("Failed");
  });
});

describe("InlineError", () => {
  it("renders the message as an alert", () => {
    render(<InlineError mode="light">Bad input</InlineError>);
    expect(screen.getByRole("alert").textContent).toContain("Bad input");
  });
});
