// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WelcomeReplayCard } from "./WelcomeReplayCard.js";

describe("WelcomeReplayCard", () => {
  it("says it changes no settings and only presents the tour", () => {
    const onShow = vi.fn();
    render(<WelcomeReplayCard mode="light" onShow={onShow} />);
    expect(screen.getByText("Replays the first-launch tour. Changes no settings.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show welcome again" }));
    expect(onShow).toHaveBeenCalledTimes(1);
  });
});
