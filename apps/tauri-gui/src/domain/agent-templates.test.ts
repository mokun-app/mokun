import { describe, expect, it } from "vitest";
import {
  connectorNeedText,
  missingConnectors,
  templateCategories,
  templateCategoryLabel,
  templatePrefill,
  templatesIn,
  templateAsksFolder,
  templateSetupText,
  templateWithFolder
} from "./agent-templates.js";
import type { AgentTemplateView } from "./agent-templates-wire.js";

function template(overrides: Partial<AgentTemplateView> = {}): AgentTemplateView {
  return {
    id: "invoice-sorter",
    category: "documents",
    handle: "invoice-sorter",
    title: "Invoice sorter",
    description: "Sorts invoices",
    instruction: "Sort each new invoice.",
    triggers: [{ kind: "folder", path: "~/Downloads", pattern: "*.pdf" }],
    tools: ["Read", "Write"],
    grants: ["Read"],
    notifyMode: "when_result",
    session: "new",
    deliver: [],
    connectors: [],
    setup: [],
    ...overrides
  };
}

describe("template categories", () => {
  it("keeps the catalog order and appends unknown ones", () => {
    const list = [
      template({ category: "on_call" }),
      template({ category: "work" }),
      template({ category: "zeta" }),
      template({ category: "work" })
    ];
    expect(templateCategories(list)).toEqual(["work", "on_call", "zeta"]);
    expect(templatesIn(list, "work")).toHaveLength(2);
    expect(templatesIn(list, null)).toHaveLength(4);
  });

  it("words a known category and passes an unknown one through", () => {
    expect(templateCategoryLabel("on_call")).toBe("On call");
    expect(templateCategoryLabel("zeta")).toBe("zeta");
  });
});

describe("templatePrefill", () => {
  it("carries the definition under the handle it is given", () => {
    const prefill = templatePrefill(template(), "invoice-sorter-2");
    expect(prefill).toMatchObject({
      handle: "invoice-sorter-2",
      title: "Invoice sorter",
      prompt: "Sort each new invoice.",
      tools: ["Read", "Write"],
      grants: ["Read"],
      notifyMode: "when_result",
      session: "new",
      deliverFile: false
    });
  });

  it("opens the folder trigger when a folder is still to choose", () => {
    const prefill = templatePrefill(template({ setup: ["folder"] }), "a");
    expect(prefill).toMatchObject({ sheet: "folder", sheetIndex: 0 });
  });

  it("opens a one-time reminder when the time is missing and there is no schedule", () => {
    const prefill = templatePrefill(template({ triggers: [], setup: ["time", "text"] }), "a");
    expect(prefill.sheet).toBe("once");
    expect(prefill.sheetIndex).toBeUndefined();
  });

  it("opens the existing schedule for a time hint", () => {
    const prefill = templatePrefill(
      template({ triggers: [{ kind: "schedule", every: "day", at: "02:00" }], setup: ["time"] }),
      "a"
    );
    expect(prefill).toMatchObject({ sheet: "schedule", sheetIndex: 0 });
  });

  it("focuses the instructions for a text hint and asks nothing otherwise", () => {
    expect(templatePrefill(template({ setup: ["text"] }), "a").focus).toBe("prompt");
    const plain = templatePrefill(template(), "a");
    expect(plain.sheet).toBeUndefined();
    expect(plain.focus).toBeUndefined();
  });

  it("delivers a file when the template does", () => {
    expect(templatePrefill(template({ deliver: ["file"] }), "a").deliverFile).toBe(true);
  });
});

describe("setup and connector hints", () => {
  it("words the first setup hint", () => {
    expect(templateSetupText(template({ setup: ["folder"] }))).toBe("Choose the folder to watch");
    expect(templateSetupText(template())).toBeNull();
  });

  it("lists connectors that are known but not connected", () => {
    const states = new Map([
      ["linear", { title: "Linear", connected: false }],
      ["notion", { title: "Notion", connected: true }],
      ["todoist", { title: "Todoist", connected: false }]
    ]);
    const needs = missingConnectors(
      template({ connectors: ["linear", "notion", "unknown", "todoist"] }),
      states
    );
    expect(needs.map((need) => need.id)).toEqual(["linear", "todoist"]);
    expect(connectorNeedText(needs)).toBe("Needs Linear or Todoist");
  });
});

describe("templateWithFolder", () => {
  const watcher = template({
    triggers: [{ kind: "folder", path: "~/Downloads", pattern: "*.pdf" }],
    grants: ["Read(~/Downloads/**)", "Edit(library/**)"],
    setup: ["folder"],
    grantFolder: "~/Downloads"
  });

  it("asks for a folder only with a folder hint and a placeholder", () => {
    expect(templateAsksFolder(watcher)).toBe(true);
    expect(templateAsksFolder(template({ setup: ["folder"] }))).toBe(false);
    expect(templateAsksFolder({ ...watcher, setup: ["time"] })).toBe(false);
  });

  it("replaces the placeholder text in the trigger path and the grant, nowhere else", () => {
    const picked = templateWithFolder(watcher, "/Users/me/$&Invoices");
    expect(picked.triggers).toEqual([
      { kind: "folder", path: "/Users/me/$&Invoices", pattern: "*.pdf" }
    ]);
    expect(picked.grants).toEqual(["Read(/Users/me/$&Invoices/**)", "Edit(library/**)"]);
    expect(templatePrefill(picked, "a").grants).toEqual(picked.grants);
  });
});
