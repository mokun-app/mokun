// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DesignPreviewUnit } from "../../domain/design-catalog.js";
import { driftBadge } from "../../domain/design-drift.js";
import { DesignPreviewBar } from "./DesignPreviewBar.js";
import { shareMenuEntries, variantMenuEntries } from "./design-preview-menus.js";

describe("the outdated mark", () => {
  const units: DesignPreviewUnit[] = [
    {
      sessionId: "s1",
      unit: "artifacts/site",
      modifiedAt: 2,
      pages: [
        {
          sessionId: "s1",
          ref: "artifacts/site/a.html",
          absolutePath: "/x/a.html",
          modifiedAt: 1,
          drift: { components: ["Button"], tokens: ["--accent"] }
        },
        { sessionId: "s1", ref: "artifacts/site/b.html", absolutePath: "/x/b.html", modifiedAt: 2 }
      ]
    }
  ];

  it("marks the variant rows of outdated pages and no other", () => {
    const entries = variantMenuEntries({
      units,
      selectedPageId: "s1/artifacts/site/b.html",
      onSelect: vi.fn()
    });
    const hints = entries.flatMap((entry) =>
      entry.kind === "item" ? [[entry.label, entry.hint]] : []
    );
    expect(hints).toEqual([
      ["a.html", "Styles changed"],
      ["b.html", undefined]
    ]);
  });

  it("shows a badge beside the variant button with the changed parts in its tooltip", () => {
    render(
      <DesignPreviewBar
        mode="light"
        pageMode={{ value: "edit", onChange: vi.fn() }}
        variant={{
          text: "a.html",
          entries: [],
          outdated: { text: "Styles changed", title: "Components: Button\nStyles: --accent" }
        }}
        device={null}
        present={null}
        zoom={null}
        exportMenu={{
          busy: false,
          entries: shareMenuEntries({ formats: ["pdf"], exporting: false, onExport: vi.fn() })
        }}
        overflow={{}}
      />
    );
    const badge = screen.getByText("Styles changed");
    expect(badge.getAttribute("title")).toContain("Button");
  });

  it("offers Update pages beside the badge, disabled while a run goes", () => {
    const onClick = vi.fn();
    const bar = (disabled: boolean) => (
      <DesignPreviewBar
        mode="light"
        pageMode={{ value: "edit", onChange: vi.fn() }}
        variant={{
          text: "a.html",
          entries: [],
          outdated: driftBadge({ components: ["Button"], tokens: [] }, { onClick, disabled })
        }}
        device={null}
        present={null}
        zoom={null}
        exportMenu={null}
        overflow={{}}
      />
    );
    const { rerender } = render(bar(false));
    fireEvent.click(screen.getByRole("button", { name: "Update pages" }));
    expect(onClick).toHaveBeenCalledOnce();
    rerender(bar(true));
    expect(screen.getByRole("button", { name: "Update pages" })).toHaveProperty("disabled", true);
  });
});
