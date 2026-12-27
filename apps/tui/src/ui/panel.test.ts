import { describe, expect, it } from "vitest";

import { BOX_HEIGHT_SHARE, ListPanel } from "./panel.js";

const ROWS = 24;
const COLUMNS = 64;
const PAGE_DOWN = "\x1b[6~";

function permission(lead: string[]): ListPanel {
  return new ListPanel(
    {
      title: "Permission",
      lead,
      items: [{ label: "Allow once" }, { label: "Deny" }],
      onCancel() {}
    },
    () => ROWS
  );
}

describe("ListPanel", () => {
  const command = Array.from({ length: 60 }, (_, at) => `echo step-${at + 1}`);

  it("keeps the choices inside the box under a long command", () => {
    const rows = permission(command).render(COLUMNS);
    expect(rows.length).toBeLessThanOrEqual(Math.floor(ROWS * BOX_HEIGHT_SHARE));
    const text = rows.join("\n");
    expect(text).toContain("Allow once");
    expect(text).toContain("Deny");
    expect(text).toContain("of 60 lines");
  });

  it("pages through the whole command and stops at its end", () => {
    const panel = permission(command);
    const seen = new Set<string>();
    for (let page = 0; page < 12; page += 1) {
      for (const row of panel.render(COLUMNS)) {
        const line = /echo step-\d+/.exec(row)?.[0];
        if (line) seen.add(line);
      }
      panel.handleInput(PAGE_DOWN);
    }
    expect(seen.size).toBe(command.length);
    expect(panel.render(COLUMNS).join("\n")).toContain("60 of 60 lines");
  });

  it("shows a short lead whole, without a position line", () => {
    const text = permission(["npm test"]).render(COLUMNS).join("\n");
    expect(text).toContain("npm test");
    expect(text).not.toContain("lines ·");
  });
});
