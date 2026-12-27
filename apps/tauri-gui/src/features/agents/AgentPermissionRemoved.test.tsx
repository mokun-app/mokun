// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import {
  EMPTY_GRANT_SECTIONS,
  type GrantRowFacts,
  type GrantSectionsView
} from "../../domain/agent-grant-sections.js";
import { removedChips, type GrantGroupId, type SectionProps } from "./AgentPermissionSections.js";

afterEach(cleanup);

const row = (rowId: string): GrantRowFacts => ({
  rowId,
  rules: [rowId],
  unused: false,
  restore: { kind: "addRules", rules: [rowId] }
});

function chips(group: GrantGroupId, removed: Partial<GrantSectionsView>): void {
  const props = {
    mode: "light",
    locked: false,
    diff: {
      added: new Set(),
      changed: new Set(),
      removed: { ...EMPTY_GRANT_SECTIONS, ...removed }
    },
    apply: vi.fn()
  } as unknown as SectionProps;
  render(<>{removedChips(props, group)}</>);
}

describe("removedChips", () => {
  it("words the web group's search switch and all websites", () => {
    chips("web", { web: { search: row("search"), sites: [{ ...row("fetch:*"), mode: "fetch" }] } });
    expect(screen.getByText("Web search")).toBeDefined();
    expect(screen.getByText("All websites")).toBeDefined();
  });

  it("keeps the own name of a removed command spelled like them", () => {
    chips("commands", {
      commands: [
        { ...row("command:search"), command: "search", pattern: false },
        { ...row("command:*"), command: "*", pattern: true }
      ]
    });
    expect(screen.getByText("search")).toBeDefined();
    expect(screen.getByText("*")).toBeDefined();
    expect(screen.queryByText("Web search")).toBeNull();
    expect(screen.queryByText("All websites")).toBeNull();
  });
});
