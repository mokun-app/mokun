// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { designImportStatus } from "../../domain/design-import-progress.js";
import { DesignImportStatusProvider } from "./design-import-status.js";
import { DesignSystemImportButtons } from "./DesignSystemPicker.js";

describe("design-system import status", () => {
  it("words each runtime phase and falls back for an unknown id", () => {
    expect(designImportStatus({ phase: "unpacking", step: 1, steps: 4 })).toBe(
      "Unpacking the archive…"
    );
    expect(designImportStatus({ phase: "future_phase", step: 1, steps: 4 })).toBe("Importing…");
    expect(designImportStatus(null)).toBeUndefined();
  });

  it("shows the phase on the busy button and the generic line without one", () => {
    const view = (status: string | undefined) => (
      <DesignImportStatusProvider status={status}>
        <DesignSystemImportButtons mode="light" importing onImport={vi.fn()} />
      </DesignImportStatusProvider>
    );
    const { rerender } = render(view("Saving to your library…"));
    expect(screen.getByRole("button", { name: "Saving to your library…" })).toBeDefined();
    rerender(view(undefined));
    expect(screen.getByRole("button", { name: "Importing…" })).toBeDefined();
  });
});
