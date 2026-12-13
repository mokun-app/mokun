// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { RuntimeErrorBanner } from "./RuntimeErrorBanner.js";

describe("RuntimeErrorBanner", () => {
  it("renders nothing without an error", () => {
    const { container } = render(
      <RuntimeErrorBanner mode="light" error={null} onDismiss={() => {}} />
    );
    expect(container.textContent).toBe("");
  });

  it("shows category and message with dismissal", () => {
    const onDismiss = vi.fn();
    render(
      <RuntimeErrorBanner
        mode="dark"
        error={{ category: "provider", message: "Connection reset", timestamp: 7 }}
        onDismiss={onDismiss}
      />
    );
    expect(screen.getByRole("alert").textContent).toContain("Connection reset");
    fireEvent.click(screen.getByLabelText("Dismiss error"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
