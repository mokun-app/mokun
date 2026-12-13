// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { hierarchyTiers, lineHeights, paletteFor, textRoles, weights } from "../theme/tokens.js";
import { panelListMetrics } from "../theme/hierarchy.js";
import {
  PanelGroupLabel,
  PanelListRow,
  PanelSection,
  PanelSectionHeader,
  PanelStack,
  PanelTile
} from "./PanelList.js";

/** A palette hex as the browser reports it back (`rgb(...)`). */
function cssColor(value: string): string {
  const probe = document.createElement("i");
  probe.style.color = value;
  return probe.style.color;
}

describe("PanelSectionHeader", () => {
  it("sets the title on the section tier with a quiet count and a chevron that follows the state", () => {
    const onToggle = vi.fn();
    const { rerender } = render(
      <PanelSectionHeader mode="light" title="Files" count="12" open={false} onToggle={onToggle} />
    );
    const heading = screen.getByRole("heading", { level: 3 });
    const button = within(heading).getByRole("button", { name: /Files/ });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.style.height).toBe(`${panelListMetrics.headerHeight}px`);
    const title = within(button).getByText("Files");
    const section = hierarchyTiers.section;
    expect(title.style.fontSize).toBe(`${textRoles[section.role].size}px`);
    expect(title.style.fontWeight).toBe(String(weights[section.weight]));
    expect(title.style.lineHeight).toBe(lineHeights[section.role]);
    const count = within(button).getByText("12");
    expect(count.style.fontSize).toBe(title.style.fontSize);
    expect(count.style.fontWeight).toBe(String(weights.regular));
    expect(count.style.fontVariantNumeric).toBe("tabular-nums");
    expect(count.style.color).not.toBe(title.style.color);
    const chevron = button.querySelector("[aria-hidden]") as HTMLElement;
    expect(chevron.style.transform).toBe("");
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(<PanelSectionHeader mode="light" title="Files" count="12" open onToggle={onToggle} />);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(chevron.style.transform).toBe("rotate(90deg)");
  });

  it("omits the count when the section has none", () => {
    render(<PanelSectionHeader mode="dark" title="Plan" open onToggle={() => {}} />);
    expect(screen.getByRole("button").textContent).not.toMatch(/\d/);
  });
});

describe("PanelGroupLabel", () => {
  it("shows a count as a detail beside the title", () => {
    render(<PanelGroupLabel mode="light" title="Report" count="3" />);
    const label = screen.getByRole("heading", { level: 4 });
    const count = within(label).getByText("3");
    expect(Number.parseFloat(count.style.fontSize)).toBeLessThanOrEqual(
      Number.parseFloat(label.style.fontSize)
    );
    expect(count.style.fontVariantNumeric).toBe("tabular-nums");
  });

  it("is a group-tier heading in the muted ink", () => {
    render(<PanelGroupLabel mode="light" title="Created" />);
    const label = screen.getByRole("heading", { level: 4, name: "Created" });
    expect(label.style.fontSize).toBe(`${textRoles[hierarchyTiers.group.role].size}px`);
    expect(label.style.fontWeight).toBe(String(weights[hierarchyTiers.group.weight]));
    expect(label.style.color).toBe(cssColor(paletteFor("light").inkMuted));
  });
});

describe("PanelSectionHeader, static", () => {
  it("is a plain heading with the count and an accessory beside it, and no button or chevron of its own", () => {
    render(
      <PanelSectionHeader
        mode="light"
        title="Running"
        count="2"
        accessory={<button type="button">Stop</button>}
      />
    );
    const heading = screen.getByRole("heading", { level: 3 });
    expect(within(heading).queryByRole("button")).toBeNull();
    expect(heading.querySelector("[aria-hidden]")).toBeNull();
    expect(heading.textContent).toBe("Running 2");
    expect(screen.getByRole("button", { name: "Stop" })).toBeDefined();
  });

  it("keeps an accessory outside the toggle of a collapsible header", () => {
    const onToggle = vi.fn();
    const onAccessory = vi.fn();
    render(
      <PanelSectionHeader
        mode="light"
        title="Preview"
        open
        onToggle={onToggle}
        accessory={
          <button type="button" onClick={onAccessory}>
            Open
          </button>
        }
      />
    );
    const toggle = screen.getByRole("button", { name: "Preview" });
    expect(toggle.contains(screen.getByRole("button", { name: "Open" }))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onAccessory).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });
});

describe("PanelStack", () => {
  const hairlines = (container: HTMLElement): HTMLElement[] =>
    Array.from(container.querySelectorAll<HTMLElement>("[aria-hidden]")).filter(
      (node) => node.style.height === "1px"
    );

  it("draws a hairline with the section padding above and below it between two sections, none after the last", () => {
    const { container } = render(
      <PanelStack mode="light">
        <PanelSection label="First">one</PanelSection>
        <PanelSection label="Second">two</PanelSection>
        <PanelSection label="Third">three</PanelSection>
      </PanelStack>
    );
    const lines = hairlines(container);
    expect(lines).toHaveLength(2);
    const pad = `${panelListMetrics.sectionPadding}px`;
    expect(lines[0]?.style.marginTop).toBe(pad);
    expect(lines[0]?.style.marginBottom).toBe(pad);
    const stack = container.firstElementChild as HTMLElement;
    expect(stack.lastElementChild).toBe(screen.getByRole("region", { name: "Third" }));
    expect(stack.firstElementChild).toBe(screen.getByRole("region", { name: "First" }));
  });

  it("takes no hairline for a child that renders nothing, and counts the sections of a fragment", () => {
    const { container } = render(
      <PanelStack mode="dark">
        {null}
        <PanelSection label="First">one</PanelSection>
        {false}
        <>
          <PanelSection label="Second">two</PanelSection>
          {null}
          <PanelSection label="Third">three</PanelSection>
        </>
      </PanelStack>
    );
    expect(hairlines(container)).toHaveLength(2);
    expect(screen.getAllByRole("region")).toHaveLength(3);
  });

  it("draws none for a single section", () => {
    const { container } = render(
      <PanelStack mode="light">
        <PanelSection label="Only">one</PanelSection>
        {false}
      </PanelStack>
    );
    expect(hairlines(container)).toHaveLength(0);
  });
});

describe("PanelListRow", () => {
  it("shows the title over the detail, a tile and a trailing tag, and acts as one button", () => {
    const onClick = vi.fn();
    render(
      <PanelListRow
        mode="light"
        tile={<PanelTile mode="light" letter="S" />}
        title="Spec"
        detail="docs.example"
        trailing={<span>Kept</span>}
        onClick={onClick}
      />
    );
    const row = screen.getByRole("button");
    expect(row.textContent).toBe("SSpecdocs.exampleKept");
    expect(row.style.minHeight).toBe(`${panelListMetrics.rowMinHeight}px`);
    expect(row.className).toContain("cx-hover-row");
    const title = within(row).getByText("Spec");
    const detail = within(row).getByText("docs.example");
    expect(title.style.fontWeight).toBe(String(weights[hierarchyTiers.row.weight]));
    expect(detail.style.fontWeight).toBe(String(weights[hierarchyTiers.detail.weight]));
    expect(Number.parseFloat(detail.style.fontSize)).toBeLessThan(
      Number.parseFloat(title.style.fontSize)
    );
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("leaves the detail line out when there is none", () => {
    render(
      <PanelListRow mode="dark" tile={<PanelTile mode="dark" glyph="file-text" />} title="Only" />
    );
    const text = screen.getByRole("button").children[1] as HTMLElement;
    expect(text.children).toHaveLength(1);
  });
});
