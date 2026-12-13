// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CompanionPet } from "./CompanionPet.js";

describe("CompanionPet", () => {
  it("shows the runtime mood as a pose and follows mood changes", () => {
    const { rerender } = render(<CompanionPet mood="thinking" />);
    const pet = screen.getByRole("button", { name: "Desk pet: Thinking" });
    expect(pet.className).toContain("cx-pet--thinking");

    rerender(<CompanionPet mood="waiting" />);
    expect(screen.getByRole("button", { name: "Desk pet: Needs your input" })).toBeDefined();
  });

  it("celebrates when busy work settles and squishes when petted", () => {
    const { rerender } = render(<CompanionPet mood="working" />);
    rerender(<CompanionPet mood="idle" />);
    const pet = screen.getByRole("button", { name: "Desk pet: All done" });
    expect(pet.className).toContain("cx-pet--celebrating");

    fireEvent.click(pet);
    expect(pet.className).toContain("cx-pet--pat");
  });
});
