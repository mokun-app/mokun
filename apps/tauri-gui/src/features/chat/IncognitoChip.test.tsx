// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IncognitoChip } from "./IncognitoChip.js";

describe("IncognitoChip", () => {
  it("asks before leaving and leaves only on the destructive answer", async () => {
    const onLeave = vi.fn(() => Promise.resolve());
    render(<IncognitoChip mode="light" onLeave={onLeave} />);
    fireEvent.click(screen.getByRole("button", { name: "Incognito · deleted when you leave" }));
    const dialog = screen.getByRole("alertdialog");
    expect(within(dialog).getByText("Leave incognito?")).toBeDefined();
    expect(within(dialog).getByText("This chat and its files are deleted.")).toBeDefined();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Incognito · deleted when you leave" }));
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Leave and delete" })
    );
    await waitFor(() => expect(onLeave).toHaveBeenCalledTimes(1));
  });
});
