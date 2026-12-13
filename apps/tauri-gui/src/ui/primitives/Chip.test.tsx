// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Chip } from "./Chip.js";
import { Eyebrow } from "./Eyebrow.js";
import { SectionTitle } from "./SectionTitle.js";
import { chipSpec, controlSizes, labelSpec, typeScale } from "../theme/tokens.js";

describe("Chip", () => {
  it("is 28 px regular and 24 px compact, on the chip spec", () => {
    render(
      <>
        <Chip mode="light">Regular</Chip>
        <Chip mode="light" size="compact">
          Compact
        </Chip>
      </>
    );
    const regular = screen.getByText("Regular");
    expect(regular.style.height).toBe(`${controlSizes.compactIcon}px`);
    expect(regular.style.padding).toBe(`0px ${chipSpec.paddingRegular}px`);
    expect(screen.getByText("Compact").style.height).toBe(`${controlSizes.miniIcon}px`);
  });

  it("makes the whole chip the button and reports a radio selection", () => {
    const onClick = vi.fn();
    render(
      <Chip mode="dark" radio selected onClick={onClick}>
        Mail
      </Chip>
    );
    const chip = screen.getByRole("radio", { name: "Mail" });
    expect(chip.getAttribute("aria-checked")).toBe("true");
    chip.click();
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("removes through a labelled button", () => {
    const onRemove = vi.fn();
    render(
      <Chip mode="light" tone="warning" removeLabel="Remove Mail" onRemove={onRemove}>
        Mail
      </Chip>
    );
    screen.getByRole("button", { name: "Remove Mail" }).click();
    expect(onRemove).toHaveBeenCalledTimes(1);
  });
});

describe("Eyebrow and SectionTitle", () => {
  it("sets the eyebrow uppercase on the label spec", () => {
    render(<Eyebrow mode="light">Sources</Eyebrow>);
    const eyebrow = screen.getByText("Sources");
    expect(eyebrow.style.textTransform).toBe("uppercase");
    expect(eyebrow.style.letterSpacing).toBe(`${labelSpec.eyebrowLetterSpacing}px`);
    expect(eyebrow.style.fontSize).toBe(`${typeScale.sectionLabel}px`);
  });

  it("sets the section title in sentence case at the section step", () => {
    render(<SectionTitle mode="light">Library</SectionTitle>);
    const title = screen.getByRole("heading", { name: "Library" });
    expect(title.style.textTransform).toBe("");
    expect(title.style.fontSize).toBe(`${typeScale.sectionTitle}px`);
  });
});
