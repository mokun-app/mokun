// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JSX } from "react";
import type { StoreConnectionStatus } from "../../application/chat-store-view.js";
import { RuntimeConnectionState, useConnectionNotice } from "./RuntimeConnectionState.js";

function Harness(props: {
  connection: StoreConnectionStatus;
  onRetry: () => void;
  layout?: "page" | "banner";
}): JSX.Element {
  const state = useConnectionNotice(
    { connection: props.connection },
    props.onRetry,
    undefined,
    1_000
  );
  return (
    <RuntimeConnectionState mode="light" state={state} layout={props.layout ?? "page"} canRetry />
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("RuntimeConnectionState", () => {
  it("stays quiet during the grace period, then reports a slow connect", () => {
    vi.useFakeTimers();
    render(<Harness connection="connecting" onRetry={() => {}} />);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByText("Still connecting to the runtime")).toBeDefined();
    expect(screen.getByRole("button", { name: "Retry" })).toBeDefined();
  });

  it("keeps the failure on screen while a Retry is pending", () => {
    const onRetry = vi.fn();
    const { rerender } = render(<Harness connection="failed" onRetry={onRetry} />);
    expect(screen.getByRole("alert")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(<Harness connection="connecting" onRetry={onRetry} />);
    const busy = screen.getByRole("button", { name: "Retrying…" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(screen.getByText("Can't reach the runtime")).toBeDefined();
    rerender(<Harness connection="ready" onRetry={onRetry} />);
    expect(screen.queryByText("Can't reach the runtime")).toBeNull();
  });

  it("renders as a notice above a transcript", () => {
    render(<Harness connection="incompatible" onRetry={() => {}} layout="banner" />);
    expect(screen.getByRole("alert").textContent).toContain("Runtime version doesn't match");
    expect(screen.getByRole("button", { name: "Retry" })).toBeDefined();
  });
});
