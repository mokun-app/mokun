import { describe, expect, it, vi } from "vitest";
import { canvasMenuEntries } from "./canvas-menu-entries.js";

const ids = (entries: ReturnType<typeof canvasMenuEntries>): string[] =>
  entries.map((entry) => entry.id);

describe("canvasMenuEntries", () => {
  it("lists the file's rows, the review group and Reload in the contract's order, grouped", () => {
    const entries = canvasMenuEntries({
      changes: { showing: false, onToggle: vi.fn() },
      present: vi.fn(),
      review: [{ kind: "item", id: "history", label: "History", onSelect: vi.fn() }],
      reload: vi.fn()
    });
    expect(ids(entries)).toEqual(["changes", "present", "group-1", "history", "group-2", "reload"]);
    expect(entries.map((entry) => (entry.kind === "item" ? entry.label : ""))).toEqual([
      "What changed",
      "Present",
      "",
      "History",
      "",
      "Reload"
    ]);
  });

  it("lists Compare with the running app after the file's rows, only for a page that offers it", () => {
    const entries = canvasMenuEntries({
      changes: { showing: false, onToggle: vi.fn() },
      present: vi.fn(),
      compare: vi.fn(),
      reload: vi.fn()
    });
    expect(ids(entries)).toEqual(["changes", "present", "group-1", "compare", "group-2", "reload"]);
    expect(entries[3]).toMatchObject({ label: "Compare with the running app" });
    expect(ids(canvasMenuEntries({ reload: vi.fn() }))).toEqual(["reload"]);
  });

  it("heads the menu with the rows of the buttons that folded away", () => {
    const entries = canvasMenuEntries({
      folded: [{ kind: "item", id: "device-fit", label: "Fit", onSelect: vi.fn() }],
      reload: vi.fn()
    });
    expect(ids(entries)).toEqual(["device-fit", "group-1", "reload"]);
  });

  it("turns What changed into Show the file while the changes are shown", () => {
    const [entry] = canvasMenuEntries({ changes: { showing: true, onToggle: vi.fn() } });
    expect(entry).toMatchObject({ id: "changes", label: "Show the file" });
  });

  it("has no separators around a missing group and nothing when nothing is offered", () => {
    expect(ids(canvasMenuEntries({ reload: vi.fn() }))).toEqual(["reload"]);
    expect(canvasMenuEntries({})).toEqual([]);
  });
});
