// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { SlashCommandMenu } from "./SlashCommandMenu.js";
import type { ComposerCommandView } from "../../domain/composer-commands.js";

const items: ComposerCommandView[] = [
  { id: "review", label: "Review", category: "Code", detail: "Find bugs" },
  { id: "research", label: "Research", category: "Analyze", detail: "Gather sources" }
];

describe("SlashCommandMenu", () => {
  it("renders items, marks the active one, and selects on press", () => {
    const onSelect = vi.fn();
    render(<SlashCommandMenu mode="light" items={items} activeIndex={1} onSelect={onSelect} />);
    expect(screen.getByRole("listbox")).toBeDefined();
    expect(screen.getByRole("option", { name: /review/ }).getAttribute("aria-selected")).toBe(
      "false"
    );
    expect(screen.getByRole("option", { name: /research/ }).getAttribute("aria-selected")).toBe(
      "true"
    );
    fireEvent.mouseDown(screen.getByRole("option", { name: /review/ }));
    expect(onSelect).toHaveBeenCalledWith(items[0]);
  });

  it("says what to write after a command that takes something", () => {
    const row = { ...items[0]!, argumentHint: "[number]" };
    render(<SlashCommandMenu mode="light" items={[row]} activeIndex={0} onSelect={() => {}} />);
    expect(screen.getByRole("option").textContent).toBe("/review[number] · Find bugs");
  });

  it("shows a command's name once, with what it does, under its group's heading", () => {
    render(
      <SlashCommandMenu
        mode="light"
        items={[
          { ...items[0]!, group: "recent" },
          { ...items[1]!, group: "mokun" }
        ]}
        activeIndex={0}
        onSelect={() => {}}
      />
    );
    expect(screen.getByRole("option", { name: /review/ }).textContent).toBe("/reviewFind bugs");
    expect(screen.getByText("Recently used")).toBeDefined();
    expect(screen.getByText("Mokun")).toBeDefined();
  });

  it("says when no command matches", () => {
    render(<SlashCommandMenu mode="dark" items={[]} activeIndex={-1} onSelect={() => {}} />);
    expect(screen.getByRole("status").textContent).toBe("No command matches");
  });
});
