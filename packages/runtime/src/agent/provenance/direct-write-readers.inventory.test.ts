import { describe, expect, it } from "vitest";

import { TOOL_EFFECTS } from "../../tools/tool-effects-rows.js";
import { DIRECT_WRITE_READERS, UNJUDGED_WRITERS } from "./direct-write-readers.js";

/** Rows that write, whether always or only for some calls (`resolveCall`). */
const writers = Object.entries(TOOL_EFFECTS)
  .filter(([, row]) => row.writesFiles || row.resolveCall)
  .map(([name]) => name)
  .filter((name) => !["git", "shell_task", "session", "browser"].includes(name));

describe("write tools and the provenance check", () => {
  it("reads the written text of every writer, or says why it is not judged", () => {
    const covered = [...Object.keys(DIRECT_WRITE_READERS), ...Object.keys(UNJUDGED_WRITERS)];
    expect(covered.sort()).toEqual(writers.sort());
  });
});
