// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { readPersonalization } from "../../domain/personalization.js";
import { AnswerStyleCard } from "./AnswerStyleCard.js";
import type { PersonalizationModel } from "./use-personalization.js";

function model(record: Record<string, unknown>, update = vi.fn()): PersonalizationModel {
  return {
    value: readPersonalization(record),
    supported: true,
    loading: false,
    error: null,
    reload: vi.fn(),
    update
  };
}

describe("AnswerStyleCard terse answers", () => {
  it("shows the stored level after the other style rows and writes a pick", () => {
    const update = vi.fn();
    render(<AnswerStyleCard mode="light" model={model({ cavemanLevel: "lite" }, update)} />);
    const group = screen.getByRole("radiogroup", { name: "Terse answers" });
    expect(group.querySelector("[aria-checked='true']")?.textContent).toBe("Lite");
    const rows = screen.getAllByRole("radiogroup").map((row) => row.getAttribute("aria-label"));
    expect(rows[rows.length - 1]).toBe("Terse answers");
    fireEvent.click(screen.getByRole("radio", { name: "Ultra" }));
    expect(update).toHaveBeenCalledWith({ terse: "ultra" });
  });

  it("shows Off while the runtime has not reported a level", () => {
    render(<AnswerStyleCard mode="light" model={model({})} />);
    const group = screen.getByRole("radiogroup", { name: "Terse answers" });
    expect(group.querySelector("[aria-checked='true']")?.textContent).toBe("Off");
  });
});
