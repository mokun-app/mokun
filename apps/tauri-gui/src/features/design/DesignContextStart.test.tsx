// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DesignSystemView } from "../../domain/design-catalog.js";
import { DesignContextStart } from "./DesignContextStart.js";

const list: DesignSystemView[] = [
  { id: "swiss", title: "Swiss", category: "", summary: "", swatches: [] },
  { id: "paper", title: "Paper", category: "", summary: "", swatches: [] }
];

describe("DesignContextStart", () => {
  it("keeps its buttons out of the status region", () => {
    render(
      <DesignContextStart
        mode="light"
        actions={{ onScreenshot: () => {}, onGitHub: async () => null }}
      />
    );
    const status = screen.getByRole("status");
    expect(status.querySelector("button")).toBeNull();
    expect(screen.getByRole("button", { name: /Screenshot/ })).toBeTruthy();
  });

  it("clears a pack system with a None row", () => {
    const onPick = vi.fn();
    render(
      <DesignContextStart
        mode="light"
        actions={{
          systems: { list, design: { outputType: "website", designSystem: "swiss" }, onPick }
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Design system/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "None" }));
    expect(onPick).toHaveBeenCalledWith(null);
  });

  it("checks None when the design has no system, and leaves an imported one alone", () => {
    const { unmount } = render(
      <DesignContextStart
        mode="light"
        actions={{ systems: { list, design: { outputType: "website" }, onPick: () => {} } }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Design system/ }));
    expect(screen.getByRole("menuitem", { name: "None" })).toBeTruthy();
    unmount();
    render(
      <DesignContextStart
        mode="light"
        actions={{
          systems: {
            list,
            design: { outputType: "website", importedDesignSystem: "Paper" },
            onPick: () => {}
          }
        }}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: /Design system/ }));
    expect(screen.queryByRole("menuitem", { name: "None" })).toBeNull();
  });
});
