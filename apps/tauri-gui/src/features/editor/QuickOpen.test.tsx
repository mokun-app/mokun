// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QuickOpen } from "./QuickOpen.js";

function setup(recent: string[] = ["src/app.ts", "README.md"]) {
  const search = vi.fn(async (query: string) =>
    query === "none"
      ? []
      : [
          { path: "src/lib/util.ts", positions: [8, 9, 10, 11] },
          { path: "util.test.ts", positions: [0, 1, 2, 3] }
        ]
  );
  const onOpen = vi.fn();
  const onClose = vi.fn();
  render(
    <QuickOpen mode="dark" search={search} recent={recent} onOpen={onOpen} onClose={onClose} />
  );
  return {
    search,
    onOpen,
    onClose,
    input: screen.getByRole("combobox", { name: "Go to file… (append :line to jump)" })
  };
}

const options = () => screen.getAllByRole("option").map((option) => option.getAttribute("title"));

describe("QuickOpen", () => {
  it("lists recently opened files for an empty query with focus in the field", () => {
    const { input } = setup();
    expect(screen.getByRole("dialog", { name: "Go to file" })).toBeDefined();
    expect(document.activeElement).toBe(input);
    expect(screen.getByText("Recently opened")).toBeDefined();
    expect(options()).toEqual(["src/app.ts", "README.md"]);
  });

  it("searches through the runtime, highlights matches and opens preview or pinned", async () => {
    const { input, search, onOpen, onClose } = setup();
    fireEvent.change(input, { target: { value: "util" } });
    await waitFor(() => expect(options()).toEqual(["src/lib/util.ts", "util.test.ts"]));
    expect(search).toHaveBeenCalledWith("util", 60);
    const first = screen.getAllByRole("option")[0] as HTMLElement;
    expect(within(first).getByText("util").tagName).toBe("MARK");
    expect(first.textContent).toContain("src/lib");
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onClose).toHaveBeenCalled();
    expect(onOpen).toHaveBeenCalledWith("util.test.ts", false, undefined);
    fireEvent.keyDown(input, { key: "ArrowUp" });
    fireEvent.keyDown(input, { key: "Enter", metaKey: true });
    expect(onOpen).toHaveBeenLastCalledWith("src/lib/util.ts", true, undefined);
  });

  it("jumps to the line after a colon and says so on the selected row", async () => {
    const { input, search, onOpen } = setup();
    fireEvent.change(input, { target: { value: "util:42" } });
    await waitFor(() => expect(options()).toEqual(["src/lib/util.ts", "util.test.ts"]));
    expect(search).toHaveBeenCalledWith("util", 60);
    expect(screen.getAllByText("Line 42")).toHaveLength(1);
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onOpen).toHaveBeenCalledWith("src/lib/util.ts", false, 42);
  });

  it("reports no matches and closes on Escape", async () => {
    const { input, onClose } = setup([]);
    expect(screen.getByText("Type to search files by name or path.")).toBeDefined();
    fireEvent.change(input, { target: { value: "none" } });
    expect(await screen.findByText("No matching files.")).toBeDefined();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });
});
