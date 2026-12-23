// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ProjectChatRow } from "./ProjectChatRow.js";
import type { SessionSummary } from "../../application/session-store.js";

describe("ProjectChatRow rename", () => {
  it("starts from the current title each time and renames only a changed text", () => {
    const onRename = vi.fn();
    const onCancelRename = vi.fn();
    const row = (title: string, renaming: boolean) => (
      <ProjectChatRow
        mode="light"
        session={{ id: "s1", title, updatedAt: 1 } as SessionSummary}
        badge={null}
        fileCount={0}
        renaming={renaming}
        onOpen={() => {}}
        onMenu={() => {}}
        onRename={onRename}
        onCancelRename={onCancelRename}
      />
    );
    const field = () => screen.getByRole("textbox") as HTMLInputElement;
    const { rerender } = render(row("Untitled", false));
    rerender(row("Garden plan", true));
    expect(field().value).toBe("Garden plan");
    fireEvent.change(field(), { target: { value: "discarded" } });
    fireEvent.keyDown(field(), { key: "Escape" });
    rerender(row("Garden plan", false));
    rerender(row("Garden plan", true));
    expect(field().value).toBe("Garden plan");
    rerender(row("Autumn garden plan", true));
    fireEvent.blur(field());
    expect(onRename).not.toHaveBeenCalled();
    expect(onCancelRename).toHaveBeenCalledTimes(2);
    fireEvent.change(field(), { target: { value: "Beds" } });
    fireEvent.blur(field());
    expect(onRename).toHaveBeenCalledWith("s1", "Beds");
  });
});
