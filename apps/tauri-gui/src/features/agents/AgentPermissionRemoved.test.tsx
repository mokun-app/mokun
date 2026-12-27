// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { GrantGroupId, GrantRowSnapshot } from "../../domain/agent-grant-diff.js";
import { removedChips, type SectionProps } from "./AgentPermissionSections.js";

afterEach(cleanup);

const row = (group: GrantGroupId, key: string, label: string): GrantRowSnapshot => ({
  group,
  key,
  label,
  level: "",
  restore: []
});

function chips(group: GrantGroupId, ...removed: GrantRowSnapshot[]): void {
  const props = {
    mode: "light",
    locked: false,
    diff: { added: new Set(), changed: new Set(), removed },
    apply: vi.fn()
  } as unknown as SectionProps;
  render(<>{removedChips(props, group)}</>);
}

describe("removedChips", () => {
  it("words the web group's search switch and all websites", () => {
    chips("web", row("web", "search", ""), row("web", "*", "*"));
    expect(screen.getByText("Web search")).toBeDefined();
    expect(screen.getByText("All websites")).toBeDefined();
  });

  it.each(["commands", "connections", "files", "other"] as const)(
    "keeps the own name of a removed row keyed like them in %s",
    (group) => {
      chips(group, row(group, "search", "search"), row(group, "*", "every tool"));
      expect(screen.getByText("search")).toBeDefined();
      expect(screen.getByText("every tool")).toBeDefined();
      expect(screen.queryByText("Web search")).toBeNull();
      expect(screen.queryByText("All websites")).toBeNull();
    }
  );
});
