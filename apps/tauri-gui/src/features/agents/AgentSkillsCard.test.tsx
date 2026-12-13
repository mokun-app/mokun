// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { SkillsCard } from "./AgentSkillsCard.js";

afterEach(cleanup);

const catalog = [
  { id: "pdf", name: "PDF" },
  { id: "docx", name: "Word documents" }
];

describe("SkillsCard", () => {
  it("lists the chosen skills by name and offers the rest of the catalog", async () => {
    const onChange = vi.fn();
    render(
      <SkillsCard
        mode="light"
        skills={["pdf"]}
        locked={false}
        listSkills={async () => catalog}
        onChange={onChange}
      />
    );
    fireEvent.click(await screen.findByRole("button", { name: "Add skill" }));
    fireEvent.click(await screen.findByRole("button", { name: "Word documents" }));
    expect(onChange).toHaveBeenCalledWith(["pdf", "docx"]);
    fireEvent.click(screen.getByRole("button", { name: "Remove skill PDF" }));
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it("shows only the add chip while no skill is chosen", async () => {
    render(
      <SkillsCard
        mode="light"
        skills={[]}
        locked={false}
        listSkills={async () => catalog}
        onChange={() => undefined}
      />
    );
    const card = await screen.findByRole("region", { name: "Skills" });
    const buttons = within(card).getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]?.textContent).toContain("Add skill");
    expect(screen.queryByText("No skills chosen.")).toBeNull();
  });

  it("marks a chosen skill the catalog no longer lists", async () => {
    render(
      <SkillsCard
        mode="light"
        skills={["gone"]}
        locked={false}
        listSkills={async () => catalog}
        onChange={() => undefined}
      />
    );
    expect(await screen.findByTitle("This skill is not installed any more.")).toBeDefined();
  });

  it("shows an id the catalog no longer lists and offers no edits when locked", async () => {
    const listSkills = vi.fn(async () => catalog);
    render(
      <SkillsCard
        mode="light"
        skills={["gone"]}
        locked
        listSkills={listSkills}
        onChange={() => undefined}
      />
    );
    await waitFor(() => expect(listSkills).toHaveBeenCalled());
    expect(screen.getByText("gone")).toBeDefined();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
