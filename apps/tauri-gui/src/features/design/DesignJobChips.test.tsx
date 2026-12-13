// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignJobChips } from "./DesignJobChips.js";
import { designJobs } from "./design-preview-menus.js";

describe("DesignJobChips", () => {
  it("shows one chip per job and runs it on a click", () => {
    const improve = vi.fn();
    const jobs = designJobs({ busy: false, improve });
    render(<DesignJobChips mode="light" jobs={jobs} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: /Improve/ }));
    expect(improve).toHaveBeenCalledTimes(1);
  });

  it("disables the chips while an earlier version is shown, naming why", () => {
    const blocked = "Back to the current version first";
    const jobs = designJobs({ busy: false, blocked, improve: vi.fn() });
    render(<DesignJobChips mode="light" jobs={jobs} blocked={blocked} />);
    const chip = screen.getByRole("button", { name: /Improve/ }) as HTMLButtonElement;
    expect(chip.disabled).toBe(true);
    expect(chip.title).toBe(blocked);
  });

  it("draws nothing without a job", () => {
    const { container } = render(<DesignJobChips mode="light" jobs={[]} />);
    expect(container.firstChild).toBeNull();
  });
});
