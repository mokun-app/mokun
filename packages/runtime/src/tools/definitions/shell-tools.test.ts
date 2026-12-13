import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { parseSource, propertyAccesses } from "../../../../../scripts/release/source-ast.mjs";
import { SHELL_TOOLS } from "./shell-tools.js";
import { STEP_DESCRIPTION_KEY } from "./step-description-param.js";

const HANDLER_FILE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "handlers/shell-tool-handlers.ts"
);

/** Argument names the handler reads off its `args` object. */
const HANDLER_READS = new Set(
  propertyAccesses(parseSource(readFileSync(HANDLER_FILE, "utf8"), HANDLER_FILE), "args").map(
    (read) => read.name
  )
);

function schemaProperties(name: string): string[] {
  const tool = SHELL_TOOLS.find((t) => t.function.name === name);
  const params = tool?.function.parameters as { properties?: Record<string, unknown> } | undefined;
  return Object.keys(params?.properties ?? {});
}

describe("shell command frontdoor schemas", () => {
  it.each(["shell_exec", "shell_start"])(
    "%s advertises only arguments the handler actually reads",
    (name) => {
      const props = schemaProperties(name);
      expect(props.length).toBeGreaterThan(0);
      // The step description is read by the rail (`agent/presentation/step-description.ts`), not the handler.
      const unread = props.filter(
        (prop) => !HANDLER_READS.has(prop) && prop !== STEP_DESCRIPTION_KEY
      );
      expect(unread).toEqual([]);
    }
  );

  it("does not advertise a no-output timeout the shell plane cannot enforce", () => {
    expect(schemaProperties("shell_exec")).not.toContain("inactivity_timeout_ms");
  });
});
