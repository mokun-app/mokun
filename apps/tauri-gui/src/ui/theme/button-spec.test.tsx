// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Button } from "../primitives/Button.js";
import { ToolbarButton, ToolbarSeparator } from "../primitives/ToolbarButton.js";
import { INTERACTION_ALPHA } from "./palette.generated";
import { buttonSpec } from "./button-spec";
import { buttonStateOpacity, radii, weights } from "./tokens";

/** Client half of `contracts/button-spec.json`; Swift `MokunButtonSpecContractTests` asserts the same table. */
const { $comment: _comment, ...contract } = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "../../../../../contracts/button-spec.json"), "utf8")
) as { $comment: string } & typeof buttonSpec;

const STEPS = Object.keys(contract.sizes) as (keyof typeof contract.sizes)[];
const light = (role: keyof typeof INTERACTION_ALPHA): number => INTERACTION_ALPHA[role].light;
const dark = (role: keyof typeof INTERACTION_ALPHA): number => INTERACTION_ALPHA[role].dark;

describe("button spec contract", () => {
  it("is the table the client declares", () => {
    expect(buttonSpec).toEqual(contract);
  });

  it("renders every size step at the contract height, padding, radius and weight", () => {
    for (const step of STEPS) {
      const { unmount } = render(
        <Button mode="light" size={step}>
          {step}
        </Button>
      );
      const style = screen.getByRole("button", { name: step }).style;
      expect(style.minHeight, step).toBe(`${contract.sizes[step].height}px`);
      expect(style.padding, step).toBe(`0px ${contract.sizes[step].paddingX}px`);
      expect(style.borderRadius, step).toBe(`${contract.text.radius}px`);
      expect(style.fontWeight, step).toBe(String(weights[contract.text.labelWeight]));
      expect(style.gap, step).toBe(`${contract.text.gap}px`);
      unmount();
    }
    expect(radii.control).toBe(contract.text.radius);
  });

  it("squares the icon-only button to its step and the danger icon to the contract size", () => {
    render(
      <>
        <Button mode="light" size="medium" iconOnly aria-label="square" />
        <Button mode="light" variant="danger" iconOnly aria-label="danger" />
      </>
    );
    expect(screen.getByLabelText("square").style.width).toBe(`${contract.sizes.medium.height}px`);
    const danger = screen.getByLabelText("danger").style;
    expect(danger.width).toBe(`${contract.dangerIcon.size}px`);
    expect(danger.borderRadius).toBe(`${contract.dangerIcon.radius}px`);
    expect(radii.row).toBe(contract.dangerIcon.radius);
  });

  it("keeps the secondary and danger state layers on the contract alphas", () => {
    const states = buttonStateOpacity;
    expect(states.secondary).toMatchObject({
      fill: contract.secondary.fill,
      pressed: contract.secondary.fillPressed,
      stroke: contract.secondary.stroke,
      disabled: contract.secondary.disabled
    });
    expect(states.dangerIcon).toEqual({
      label: contract.dangerIcon.label,
      labelPressed: contract.dangerIcon.labelPressed,
      fill: contract.dangerIcon.fill,
      pressed: contract.dangerIcon.fillPressed,
      stroke: contract.dangerIcon.stroke
    });
    render(
      <Button mode="light" disabled>
        Off
      </Button>
    );
    expect(screen.getByRole("button", { name: "Off" }).style.opacity).toBe(
      String(contract.secondary.disabled)
    );
  });

  it("keeps the generated state variables on the contract in both modes", () => {
    for (const read of [light, dark]) {
      expect(read("primaryDisabled")).toBe(contract.primary.disabledFill);
      expect(read("primaryLabelDisabled")).toBe(contract.primary.disabledLabel);
      expect(read("primaryShadow")).toBe(contract.primary.shadow);
      expect(read("primaryShadowPressed")).toBe(contract.primary.shadowPressed);
      expect(read("secondaryFill")).toBe(contract.secondary.fill);
      expect(read("secondaryPressed")).toBe(contract.secondary.fillPressed);
      expect(read("iconPressed")).toBe(contract.toolbar.pressed);
      expect(read("toolbarHover")).toBe(contract.toolbar.hover);
      expect(read("toolbarActivePressed")).toBe(contract.toolbar.activePressed);
      expect(read("dangerIconPressed")).toBe(contract.dangerIcon.fillPressed);
      expect(read("dangerLabelPressed")).toBe(contract.dangerIcon.labelPressed);
    }
  });

  it("renders the toolbar button, its labelled form and separator on the contract", () => {
    const { container } = render(
      <>
        <ToolbarButton mode="light" label="Plain" glyph="gear" />
        <ToolbarButton mode="light" label="Verb" glyph="gear" text="Verb" pressed disabled />
        <ToolbarSeparator mode="light" />
      </>
    );
    const plain = screen.getByRole("button", { name: "Plain" });
    expect(plain.style.height).toBe(`${contract.toolbar.size}px`);
    expect(plain.style.borderRadius).toBe(`${contract.toolbar.radius}px`);
    expect(radii.toolbarButton).toBe(contract.toolbar.radius);
    expect((plain.firstElementChild as HTMLElement).style.width).toBe(`${contract.text.glyph}px`);
    const verb = screen.getByRole("button", { name: "Verb" });
    expect(verb.style.padding).toBe(`0px ${contract.toolbar.labelledPaddingX}px`);
    expect(verb.style.gap).toBe(`${contract.toolbar.gap}px`);
    expect(verb.style.fontWeight).toBe(String(weights[contract.toolbar.labelWeight]));
    expect(verb.style.opacity).toBe(String(contract.toolbar.disabled));
    expect(verb.style.background).toContain(`${contract.toolbar.active})`);
    const rule = container.lastElementChild as HTMLElement;
    expect(rule?.style.background).toContain(`${contract.toolbar.separator})`);
  });
});
