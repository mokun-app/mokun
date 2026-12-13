import { describe, expect, it } from "vitest";
import { resolveAnchorTarget } from "./anchored-edit-resolve.js";
import { findPlacementErrors } from "./workspace-write/structure-prologue.js";
import { normalizeTodoListInput, TodoListInputError } from "./todo-list-input.js";
import { planBrowserBatch } from "./browser-pane/browser-pane-batch.js";

describe("multi-line anchors", () => {
  const lines = ["function a() {", "  return 1;", "}", "const b = 2;"];
  const hashes = ["Alpha", "Bravo", "Charlie", "Delta"];

  it("uses the first line for anchor and the last for end_anchor", () => {
    const start = resolveAnchorTarget("anchor", "function a() {\n  return 1;\n}", hashes, lines);
    const end = resolveAnchorTarget("end_anchor", "  return 1;\n}\nconst b = 2;", hashes, lines);
    expect(start.index).toBe(0);
    expect(end.index).toBe(3);
    expect(start.normalization).toMatch(/first line/);
  });
});

describe("module placement", () => {
  it("accepts a re-export after body code in an ES module", () => {
    const content = 'const a = 1;\nexport { b } from "./b.js";\nimport c from "./c.js";\n';
    expect(findPlacementErrors("src/index.ts", content)).toEqual([]);
  });
});

describe("todo items", () => {
  it("reads the only extra string as content and refuses an item without any", () => {
    expect(normalizeTodoListInput([{ label: "Write tests", status: "pending" }])[0]?.content).toBe(
      "Write tests"
    );
    expect(() => normalizeTodoListInput([{ status: "pending" }], [], { strict: true })).toThrow(
      TodoListInputError
    );
  });
});

describe("browser batch", () => {
  it("runs the valid prefix and says where it stopped", () => {
    const plan = planBrowserBatch([
      { action: "click", ref: "e1" },
      { action: "pdf" },
      { action: "click", ref: "e2" }
    ]);
    expect(plan.ok && plan.calls).toHaveLength(1);
    expect(plan.ok && plan.stopped?.step).toBe(2);
  });
});
