import { describe, expect, it } from "vitest";

import { PER_CALL_GUARDS } from "./per-call-guards.js";

describe("per-call guard order", () => {
  it("is the precedence both loops share", () => {
    expect(PER_CALL_GUARDS.map((guard) => guard.id)).toEqual([
      "skill_tool",
      "shell_reuse",
      "egress_destination",
      "file_upload",
      "parent_guard_facts",
      "write_reuse",
      "write_boundary",
      "read_boundary",
      "renderer_owned_write",
      "create_over_existing",
      "skill_write_scope"
    ]);
  });
});
