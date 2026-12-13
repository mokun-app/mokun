import { describe, expect, it } from "vitest";
import { withShellPathNote } from "./builtin-deliverable-dispatch.js";

const NOTE = "(path rewrite: script scripts/x.py run as /pkg/scripts/x.py)";

describe("withShellPathNote", () => {
  it("appends the note as a trailing line to a plain foreground result", () => {
    expect(withShellPathNote("done", NOTE)).toBe(`done\n${NOTE}`);
  });

  it("adds a field to a started-task JSON handle and keeps it parseable", () => {
    const handle = JSON.stringify({ success: true, task_id: "t1", message: "Started" });
    const parsed = JSON.parse(withShellPathNote(handle, NOTE)) as Record<string, unknown>;
    expect(parsed).toMatchObject({ success: true, task_id: "t1", message: "Started" });
    expect(parsed.path_note).toBe(NOTE);
  });

  it("does not inject into JSON that the command itself printed", () => {
    const printed = JSON.stringify({ a: 1 });
    expect(withShellPathNote(printed, NOTE)).toBe(`${printed}\n${NOTE}`);
  });
});
