// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DesignImportNotes } from "../../domain/design-import-notes.js";
import { DesignChosenSystem } from "./DesignChosenSystem.js";

const notes: DesignImportNotes = {
  systemId: "acme",
  title: "Acme Template",
  warnings: [
    { code: "layout_pictures_failed", text: "The layouts have no pictures: no renderer here." },
    { code: "vector_pictures", text: "EMF/WMF vector pictures are kept as assets." }
  ]
};

describe("DesignChosenSystem import notes", () => {
  it("lists what the import could not carry over under the system's name and dismisses them", () => {
    const onDismiss = vi.fn();
    render(
      <DesignChosenSystem mode="light" preview={null} notes={notes} onDismissNotes={onDismiss} />
    );
    const region = screen.getByRole("status", { name: "Import notes for “Acme Template”" });
    expect(region.querySelectorAll("li")).toHaveLength(2);
    expect(screen.getByText("EMF/WMF vector pictures are kept as assets.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("shows nothing for an import that carried everything", () => {
    const { container } = render(<DesignChosenSystem mode="light" preview={null} notes={null} />);
    expect(container.textContent).toBe("");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
