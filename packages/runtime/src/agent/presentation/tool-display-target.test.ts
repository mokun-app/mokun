import { describe, expect, it } from "vitest";

import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { buildToolPresentation } from "./build-tool-presentation.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";
import { TOOL_DISPLAY_TARGETS } from "./tool-display-target.js";

/** Builtins that act on nothing nameable: no row target by design. */
const NO_TARGET = new Set([
  "workspace_pwd",
  "scip_index_workspace",
  "workspace_package_security_check",
  "workspace_environment_check",
  "shell_stdin",
  "shell_read",
  "shell_kill",
  "shell_list",
  "extract_memory",
  "read_project_chat",
  "list_project_documents",
  "update_project_instructions",
  "update_todo_list",
  "request_user_input",
  "request_run_goal",
  "read_session",
  "mark_chapter",
  "mokun_app_status",
  "suggest_followups",
  // A program body is no target; the row says it chains integration calls.
  "run_mcp_script"
]);

/** Rows whose finished detail comes from the output, not the arguments. */
const TARGET_FROM_OUTPUT = new Set(["create_inline_widget"]);

type Schema = {
  type?: string;
  enum?: unknown[];
  items?: Schema;
  properties?: Record<string, Schema>;
};

/** Arguments shaped like the tool's schema, every string distinct. */
function schemaArgs(schema: Schema, counter = { n: 0 }, depth = 0): unknown {
  if (schema.enum?.length) return schema.enum[0];
  switch (schema.type) {
    case "number":
    case "integer":
      return 3;
    case "boolean":
      return true;
    case "array":
      return depth > 3 || !schema.items
        ? []
        : [
            schemaArgs(schema.items, counter, depth + 1),
            schemaArgs(schema.items, counter, depth + 1)
          ];
    case "object":
      return Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, value]) => [
          key,
          schemaArgs(value, counter, depth + 1)
        ])
      );
    default:
      return `invented-${(counter.n += 1)}`;
  }
}

const tools = (
  BUILTIN_TOOLS as unknown as Array<{ function?: { name: string; parameters: Schema } }>
)
  .map((tool) => tool.function)
  .filter((fn): fn is { name: string; parameters: Schema } => fn !== undefined);

function rows(toolName: string, args: Record<string, unknown>, output = "{}") {
  return {
    running: buildToolPresentation({ toolName, args, phase: "running" }),
    completed: buildToolPresentation({ toolName, args, phase: "completed", rawOutput: output })
  };
}

describe("rail target of every builtin tool", () => {
  for (const { name, parameters } of tools) {
    if (NO_TARGET.has(name)) {
      it(`${name} has no target`, () => {
        const args = schemaArgs(parameters) as Record<string, unknown>;
        const { running, completed } = rows(name, args);
        expect(running.subtitle).toBeUndefined();
        expect(completed.subtitle).toBeUndefined();
      });
      continue;
    }
    it(`${name} names its target while running and when finished`, () => {
      const args = schemaArgs(parameters) as Record<string, unknown>;
      const { running, completed } = rows(name, args);
      expect(
        running.subtitle,
        "a new tool declares its target in TOOL_DISPLAY_TARGETS"
      ).toBeTruthy();
      if (!TARGET_FROM_OUTPUT.has(name)) expect(completed.subtitle).toBe(running.subtitle);
    });
  }

  it("declares only tools that exist", () => {
    const names = new Set(tools.map((tool) => tool.name));
    for (const declared of Object.keys(TOOL_DISPLAY_TARGETS))
      expect(names.has(declared)).toBe(true);
  });
});

describe("declared target shapes", () => {
  it("counts the files of a nested array, running and finished alike", () => {
    const args = {
      files: [
        { path: "src/a.ts", edits: [] },
        { path: "src/b.ts", edits: [] },
        { path: "src/c.ts", edits: [] }
      ]
    };
    const { running, completed } = rows(
      "workspace_edit_anchored",
      args,
      JSON.stringify({ results: [{ path: "src/a.ts" }] })
    );
    expect(running.subtitle).toBe("src/a.ts and 2 more");
    expect(completed.subtitle).toBe("src/a.ts and 2 more");
    expect(completed.targetPath).toBe("src/a.ts");
  });

  it("words the other targets in the reader's language, never as a bare count", () => {
    const { completed } = rows("workspace_edit_anchored", {
      files: [
        { path: "src/a.ts", edits: [] },
        { path: "src/b.ts", edits: [] }
      ]
    });
    const subtitle = completed.phrases?.subtitle;
    expect(renderStepPhrase("de", subtitle)).toBe("src/a.ts und 1 weitere");
    expect(renderStepPhrase("fr", subtitle)).toBe("src/a.ts et 1 de plus");
    expect(renderStepPhrase("ja", subtitle)).toBe("src/a.ts ほか 1 件");
  });

  it("reads a replacement list the same way", () => {
    const { running } = rows("workspace_replace_symbol", {
      replacements: [
        { path: "lib/x.ts", symbol: "f" },
        { path: "lib/y.ts", symbol: "g" }
      ]
    });
    expect(running.subtitle).toBe("lib/x.ts and 1 more");
  });

  it("gives a git call no detail line that only repeats its action", () => {
    expect(rows("git", { action: "pr_review", operation: "checks" }).completed.subtitle).toBe(
      undefined
    );
    expect(
      rows("git", { action: "pr_review", operation: "create", title: "Round the fee" }).completed
        .subtitle
    ).toBe("Round the fee");
  });

  it("shows a move as source and destination", () => {
    const { completed } = rows("workspace_move", { from: "old/a.ts", to: "new/a.ts" });
    expect(completed.subtitle).toBe("old/a.ts → new/a.ts");
    expect(completed.targetPath).toBe("new/a.ts");
  });

  it("keeps a label target out of the file slot, whatever the output names", () => {
    const { completed } = rows("load_skill", { skill_id: "invented-skill" }, '{"path":"x/y.md"}');
    expect(completed.subtitle).toBe("invented-skill");
    expect(completed.targetPath).toBeUndefined();
  });

  it("counts a list of pages", () => {
    const { running } = rows("web_fetch", {
      urls: ["https://example.test/a", "https://example.test/b"]
    });
    expect(running.subtitle).toBe("example.test/a and 1 more");
  });

  it("falls back to the generic names for a tool without a declaration", () => {
    const { running, completed } = rows("mcp_invented_lookup", { query: "invented words" });
    expect(running.subtitle).toBe("invented words");
    expect(completed.subtitle).toBe("invented words");
  });
});

describe("call_mcp_tool keeps its title", () => {
  const variants: Array<Record<string, unknown>> = [
    { name: "invented__make_ticket", arguments: { a: 1 } },
    { name: "invented__make_ticket" },
    { name: "invented__make_ticket", arguments: '{"a":1}' }
  ];
  for (const args of variants) {
    it(`for ${JSON.stringify(Object.keys(args))}`, () => {
      const { running, completed } = rows("call_mcp_tool", args, '{"ok":true}');
      expect(running.title).toBe("Invented make ticket");
      expect(completed.title).toBe(running.title);
      expect(completed.subtitle).toBe(running.subtitle);
    });
  }
});
