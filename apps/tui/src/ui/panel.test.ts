import { stripVTControlCharacters } from "node:util";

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
  it("draws a label of several lines in one row", () => {
    const items = [{ label: "cat <<EOF\n  north quay\nEOF", hint: "done" }];
    const rows = new ListPanel({ title: "Tasks\nnow", items, onCancel() {} }, () => 40).render(60);
    expect(rows.every((row) => !row.includes("\n"))).toBe(true);
    expect(rows.join("\n")).toContain("cat <<EOF north quay EOF");
  });

  it("follows a list that changes while it is open, and tells no match from no entry", () => {
    let names: string[] = [];
    const live = () => names.map((label) => ({ label }));
    const options = { title: "Agents", items: live(), live, empty: "None yet", onCancel() {} };
    const panel = new ListPanel(options, () => 40);
    expect(panel.render(60).join("\n")).toContain("None yet");
    names = ["Marigold"];
    expect(panel.render(60).join("\n")).toContain("Marigold");
    panel.handleInput("x");
    expect(panel.render(60).join("\n")).toContain("Nothing matches");
  });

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

  it("keeps the paging keys only while part of the lead is out of sight", () => {
    const long = permission(command);
    const short = permission(["echo north quay"]);
    for (const panel of [long, short]) panel.render(COLUMNS);
    expect(long.capturesViewportInput).toBe(true);
    expect(short.capturesViewportInput).toBe(false);
  });

  it("pages through a long list and jumps to its ends", () => {
    const items = Array.from({ length: 80 }, (_, at) => ({ label: `berth ${at + 1}` }));
    const panel = new ListPanel({ title: "Berths", items, onCancel() {} }, () => ROWS);
    const active = () =>
      Number(/› berth (\d+)/.exec(stripVTControlCharacters(panel.render(COLUMNS).join("\n")))?.[1]);
    expect(active()).toBe(1);
    panel.handleInput(PAGE_DOWN);
    const second = active();
    expect(second).toBeGreaterThan(5);
    panel.handleInput(PAGE_DOWN);
    expect(active()).toBeGreaterThan(second);
    panel.handleInput("\x1b[F");
    expect(active()).toBe(80);
    panel.handleInput(PAGE_DOWN);
    expect(active()).toBe(80);
    panel.handleInput("\x1b[H");
    expect(active()).toBe(1);
  });

  it("shows a short lead whole, without a position line", () => {
    const text = permission(["npm test"]).render(COLUMNS).join("\n");
    expect(text).toContain("npm test");
    expect(text).not.toContain("lines ·");
  });

  it("shows the key legend and the lower edge of a long list on any height", () => {
    const items = Array.from({ length: 60 }, (_, at) => ({
      label: `Row ${at}`,
      detail: "Explains the row at length. ".repeat(12)
    }));
    for (const height of [20, 30, 44, 60]) {
      const panel = new ListPanel({ title: "Long", items, onCancel() {} }, () => height);
      const rows = panel.render(COLUMNS);
      expect(rows.length).toBeLessThanOrEqual(Math.floor(height * BOX_HEIGHT_SHARE));
      expect(rows.join("\n")).toContain("esc close");
    }
  });

  it("keeps its height and its columns whichever row is highlighted, and while typing", () => {
    const steps: string[] = [];
    const items = [
      {
        label: "Bell",
        section: "Terminal",
        hint: "On",
        detail: "Rings when a boat arrives. ".repeat(5)
      },
      {
        label: "Pier",
        section: "Terminal",
        hint: "North",
        step: (by: number) => steps.push(`${by}`)
      },
      { label: "Quay", section: "Harbour", hint: "/quay", detail: "One line." }
    ];
    const panel = new ListPanel(
      { title: "Settings", items, columns: true, onCancel() {} },
      () => 40
    );
    const seen = [];
    for (const key of ["\x1b[B", "\x1b[C", "\x1b[D", "\x1b[B", "q", "u", "x"]) {
      seen.push(panel.render(COLUMNS));
      panel.handleInput(key);
    }
    seen.push(panel.render(COLUMNS));
    expect(new Set(seen.map((rows) => rows.length)).size).toBe(1);
    expect(steps).toEqual(["1", "-1"]);
    const column = (rows: string[]) =>
      stripVTControlCharacters(rows.find((row) => row.includes("North"))!).indexOf("North");
    expect(column(seen[0]!)).toBe(column(seen[1]!));
  });

  const mouse = { width: COLUMNS, height: ROWS, shift: false, alt: false, ctrl: false } as const;
  const at = (panel: ListPanel, text: string) =>
    panel.render(COLUMNS).findIndex((row) => stripVTControlCharacters(row).includes(text));

  it.each([false, true])("takes the row a click is on, docked: %s", (docked) => {
    const taken: string[] = [];
    const items = ["North", "South"].map((label) => ({ label, run: () => taken.push(label) }));
    const panel = new ListPanel(
      { title: "Quay", lead: ["Which one?"], items, docked, onCancel() {} },
      () => ROWS
    );
    const place = (text: string) => {
      const y = at(panel, text);
      return { ...mouse, button: "left", x: 6, y, screenX: 6, screenY: y } as const;
    };
    panel.handleMouse({ ...place("South"), type: "move", button: "none" });
    expect(stripVTControlCharacters(panel.render(COLUMNS)[at(panel, "South")]!)).toContain(
      "› South"
    );
    panel.handleMouse({ ...place("South"), type: "click" });
    panel.handleMouse({ ...place("Which one?"), type: "click" });
    expect(taken).toEqual(["South"]);
  });

  it("opens on the choice in use and says which one it is", () => {
    const taken: string[] = [];
    const items = ["North", "South", "East"].map((label) => ({
      label,
      hint: label === "East" ? "" : "quay",
      current: label === "South",
      run: () => taken.push(label)
    }));
    const panel = new ListPanel({ title: "Quay", items, onCancel() {} }, () => ROWS);
    const text = stripVTControlCharacters(panel.render(COLUMNS).join("\n"));
    expect(text).toMatch(/› South\s+quay · in use/);
    expect(text.match(/in use/g)).toHaveLength(1);
    panel.handleInput("\r");
    expect(taken).toEqual(["South"]);
  });

  it("scrolls a long lead with the wheel and leaves the choice alone", () => {
    const panel = permission(command);
    panel.render(COLUMNS);
    const place = { x: 6, y: 3, screenX: 6, screenY: 3 };
    panel.handleMouse({ ...mouse, ...place, type: "wheel", button: "none", wheelDelta: 5 });
    const text = stripVTControlCharacters(panel.render(COLUMNS).join("\n"));
    expect(text).toContain("6–");
    expect(text).toContain("› Allow once");
  });
});
