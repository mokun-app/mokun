// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { PermissionInlineBar } from "./PermissionInlineBar.js";
import { assertAccessible } from "../../test/a11y-assertions.js";
import { pendingPermissionFixture } from "../../test/fixtures/permission-view.js";
import type { PermissionPresentationView } from "../../application/interaction-store.js";

const GREETING = [
  "--- src/greeting.ts",
  "+++ src/greeting.ts",
  "@@ -1,2 +1,3 @@",
  " export const name = 'Ada';",
  "-export const hello = 'hi';",
  "+export const hello = 'hello';",
  "+export const bye = 'bye';"
].join("\n");

const NOTES = ["--- docs/notes.md", "+++ docs/notes.md", "@@ -0,0 +1,1 @@", "+# Notes"].join("\n");

function card(presentation: Partial<PermissionPresentationView>) {
  return render(
    <PermissionInlineBar
      mode="light"
      prompt={pendingPermissionFixture({
        toolName: "workspace_replace",
        reason: "workspace_replace src/greeting.ts",
        presentation: {
          title: "Approval needed",
          subtitle: "",
          preview: "workspace_replace src/greeting.ts",
          ...presentation
        }
      })}
      busy={false}
      error={null}
      onAllow={vi.fn()}
      onDeny={vi.fn()}
    />
  );
}

describe("PermissionInlineBar with a diff", () => {
  it("shows the change in place of the preview, path and counts once", () => {
    const { container } = card({ diff: GREETING });
    expect(screen.queryByText("workspace_replace src/greeting.ts")).toBeNull();
    expect(container.querySelector("pre")).toBeNull();
    expect(screen.getAllByText("src/greeting.ts")).toHaveLength(1);
    expect(screen.getAllByText("+2")).toHaveLength(1);
    expect(screen.getAllByText("−1")).toHaveLength(1);
    expect(screen.getByText("export const bye = 'bye';")).toBeTruthy();
  });

  it("keeps the preview when there is no diff", () => {
    const { container } = card({});
    expect(container.querySelector("pre")?.textContent).toBe("workspace_replace src/greeting.ts");
    expect(screen.queryByRole("region", { name: "Diff" })).toBeNull();
  });

  it("holds command, form and change in an area that shows when more lies below", () => {
    const command = card({});
    expect(command.container.querySelector("pre")?.closest("[data-scroll-area]")).not.toBeNull();
    command.unmount();
    const form = card({ fields: [{ label: "City", value: "Kiel", depth: 0, block: false }] });
    expect(form.container.querySelector("dl")?.closest("[data-scroll-area]")).not.toBeNull();
    form.unmount();
    card({ diff: GREETING });
    expect(screen.getByRole("region", { name: "Diff" }).hasAttribute("data-scroll-area")).toBe(
      true
    );
  });

  it("keeps the preview when the diff holds nothing to show", () => {
    const { container } = card({ diff: "[binary or non-text content — diff omitted]" });
    expect(container.querySelector("pre")).not.toBeNull();
  });

  it("lists several files one after the other, each with its own counts", () => {
    card({ diff: `${GREETING}\n\n${NOTES}` });
    const files = within(screen.getByRole("region", { name: "Diff" })).getAllByRole("group");
    expect(files.map((file) => file.getAttribute("aria-label"))).toEqual([
      "src/greeting.ts",
      "docs/notes.md"
    ]);
    expect(within(files[1]!).getByText("+1")).toBeTruthy();
    expect(within(files[1]!).queryByText(/^−/)).toBeNull();
    expect(within(files[0]!).queryByText("# Notes")).toBeNull();
  });

  it("leaves out the counts of a capped diff", () => {
    card({ diff: `${GREETING}\n…[diff truncated at 200 lines]` });
    expect(screen.queryByText("+2")).toBeNull();
  });

  it("passes the accessibility audit with several files", () => {
    const { container } = card({ diff: `${GREETING}\n\n${NOTES}` });
    assertAccessible(container);
  });

  it("is a named region the keyboard can scroll, silent in the live dock", () => {
    card({ diff: GREETING });
    const region = screen.getByRole("region", { name: "Diff" });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(region.getAttribute("aria-live")).toBe("off");
    expect(screen.getByRole("button", { name: /Allow/ })).toBeTruthy();
    expect(region.contains(screen.getByRole("button", { name: /Allow/ }))).toBe(false);
  });
});
