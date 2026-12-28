import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { PATH_ARG_ALIASES } from "../agent/dialect/path-arg-aliases.js";

import { planModeRefusal } from "../permissions/approval-mode.js";
import { createSubAgentToolDescriptors } from "../agent/spawn-sub-agent-tool.js";
import { BUILTIN_TOOLS } from "./agent-tools.js";
import { BUILTIN_EFFECT_WITHOUT_ROW } from "./tool-effects-unrowed.js";
import { FILE_WRITE_TOOLS, resolveToolCallEffects, TOOL_EFFECTS } from "./tool-effects.js";
import {
  READ_ONLY_BUILTIN_TOOLS,
  OBSERVE_ONLY_BUILTIN_TOOLS,
  EXECUTING_OR_WRITING_BUILTIN_TOOLS,
  CHAT_CARD_TOOLS,
  DRY_RUN_READ_TOOLS,
  toolCallDeclaredReadOnly,
  toolCallObservesLiveState,
  resultTimedOutWaiting
} from "./tool-effects-read-only.js";
import {
  PATH_NAMED_NON_PATH_ARGUMENTS,
  permissionPathArgumentKeys,
  undeclaredPathArguments,
  EXTERNAL_READ_ARGUMENTS
} from "./tool-effects-path-arguments.js";
import {
  extractCallTargetPaths,
  CONTENT_READ_ARGUMENTS,
  FILE_LISTING_READ_TOOLS,
  READ_ONLY_WITHOUT_FILE_CONTENT,
  READ_TARGET_ARGUMENTS,
  readIdentity
} from "./tool-effects-read-targets.js";

describe("read-only declaration (complement of TOOL_EFFECTS)", () => {
  it("classifies every registered builtin exactly once", () => {
    const names = BUILTIN_TOOLS.map((tool) => tool.function.name);
    const unclassified = names.filter(
      (name) =>
        TOOL_EFFECTS[name] === undefined &&
        !READ_ONLY_BUILTIN_TOOLS.has(name) &&
        BUILTIN_EFFECT_WITHOUT_ROW[name] === undefined
    );
    expect(
      unclassified.sort(),
      "declare it in TOOL_EFFECTS, the read-only list or BUILTIN_EFFECT_WITHOUT_ROW"
    ).toEqual([]);
    const subAgentTools = createSubAgentToolDescriptors().map((tool) => tool.name);
    for (const name of Object.keys(BUILTIN_EFFECT_WITHOUT_ROW)) {
      expect([...names, ...subAgentTools], `${name} is not a registered tool`).toContain(name);
      expect(TOOL_EFFECTS[name], `${name} has an effect row and a declaration`).toBe(undefined);
    }
    for (const name of READ_ONLY_BUILTIN_TOOLS) {
      expect(names, `${name} is not a registered builtin`).toContain(name);
      expect(TOOL_EFFECTS[name], `${name} has an effect row and a read-only declaration`).toBe(
        undefined
      );
    }
  });

  it("treats unknown tools, undeclared MCP tools and shell stdin as not read-only", () => {
    expect(toolCallDeclaredReadOnly("workspace_read", {})).toBe(true);
    expect(toolCallDeclaredReadOnly("git", { action: "status" })).toBe(true);
    expect(toolCallDeclaredReadOnly("some_future_tool", {})).toBe(false);
    expect(toolCallDeclaredReadOnly("mcp_github_create_issue", {})).toBe(false);
    expect(toolCallDeclaredReadOnly("mcp_docs_search", {}, { isMcpToolReadOnly: () => true })).toBe(
      true
    );
    expect(toolCallDeclaredReadOnly("shell_task", { action: "stdin", input: "ls" })).toBe(false);
    expect(toolCallDeclaredReadOnly("shell_task", { action: "read" })).toBe(true);
  });
});

describe("dry run executes only what looks or draws a chat card", () => {
  it("lists registered builtins, never one that runs code or writes a store", () => {
    const names = BUILTIN_TOOLS.map((tool) => tool.function.name);
    for (const name of DRY_RUN_READ_TOOLS) {
      expect(names, `${name} is not a registered builtin`).toContain(name);
      expect(EXECUTING_OR_WRITING_BUILTIN_TOOLS.has(name), name).toBe(false);
    }
    for (const name of CHAT_CARD_TOOLS) {
      expect(DRY_RUN_READ_TOOLS.has(name), name).toBe(true);
      expect(toolCallDeclaredReadOnly(name, {}), name).toBe(true);
    }
  });
});

describe("plan mode observes only", () => {
  it("splits every scheduling-read-only builtin into observing or executing/writing", () => {
    for (const name of EXECUTING_OR_WRITING_BUILTIN_TOOLS) {
      expect(READ_ONLY_BUILTIN_TOOLS.has(name), `${name} is not a read-only builtin`).toBe(true);
    }
    for (const name of READ_ONLY_BUILTIN_TOOLS) {
      expect(OBSERVE_ONLY_BUILTIN_TOOLS.has(name)).toBe(
        !EXECUTING_OR_WRITING_BUILTIN_TOOLS.has(name)
      );
    }
  });

  it("refuses code-running and store-writing builtins, allows readers", () => {
    for (const name of EXECUTING_OR_WRITING_BUILTIN_TOOLS) {
      expect(toolCallDeclaredReadOnly(name, {}), name).toBe(false);
      expect(planModeRefusal("plan", name, "{}"), name).toMatch(/plan mode/);
    }
    expect(toolCallDeclaredReadOnly("workspace_read", {})).toBe(true);
    expect(planModeRefusal("plan", "workspace_read", '{"path":"a.ts"}')).toBeUndefined();
  });
});

describe("file a call names", () => {
  it("classifies every read-only builtin by how its output carries file content", () => {
    const classes = [
      new Set(Object.keys(CONTENT_READ_ARGUMENTS)),
      FILE_LISTING_READ_TOOLS,
      READ_ONLY_WITHOUT_FILE_CONTENT
    ];
    const problems: string[] = [];
    for (const name of READ_ONLY_BUILTIN_TOOLS) {
      const hits = classes.filter((set) => set.has(name)).length;
      if (hits !== 1) problems.push(`${name}: ${hits} classes`);
    }
    for (const set of classes) {
      for (const name of set) {
        if (!READ_ONLY_BUILTIN_TOOLS.has(name) && name !== "run_analysis") {
          problems.push(`${name}: not a read-only builtin`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("declares path arguments only for registered read-only builtins", () => {
    for (const name of Object.keys(READ_TARGET_ARGUMENTS)) {
      expect(READ_ONLY_BUILTIN_TOOLS.has(name), `${name} is not a read-only builtin`).toBe(true);
    }
  });

  it("declares external reads only for registered read-only builtins", () => {
    for (const name of Object.keys(EXTERNAL_READ_ARGUMENTS)) {
      expect(READ_ONLY_BUILTIN_TOOLS.has(name), `${name} is not a read-only builtin`).toBe(true);
      expect(
        TOOL_EFFECTS[name]?.externalReadArguments,
        `${name} declares it twice`
      ).toBeUndefined();
    }
  });

  it("reads a file from a read tool's argument and a document address", () => {
    expect(extractCallTargetPaths("workspace_read", { path: "src/a.ts" })).toEqual(["src/a.ts"]);
    expect(extractCallTargetPaths("workspace_read", { path: "Costs.xlsx#Sheet1!A1:B2" })).toEqual([
      "Costs.xlsx"
    ]);
    expect(extractCallTargetPaths("workspace_read_skeleton", { paths: ["a.ts", "b.ts"] })).toEqual([
      "a.ts",
      "b.ts"
    ]);
  });

  it("takes write subjects from the effect registry and nothing from scope tools", () => {
    expect(extractCallTargetPaths("workspace_create", { path: "out.md", content: "x" })).toEqual([
      "out.md"
    ]);
    expect(extractCallTargetPaths("workspace_move", { from: "a", to: "b" })).toEqual(["a", "b"]);
    expect(extractCallTargetPaths("workspace_glob", { pattern: "**/*.ts" })).toEqual([]);
    expect(extractCallTargetPaths("shell_exec", { command: "ls" })).toEqual([]);
  });
});

describe("read identity", () => {
  it("separates windows and batches of one file, and ignores path spelling and order", () => {
    const id = (args: Record<string, unknown>) => readIdentity("workspace_read", args);
    expect(id({ path: "a.ts", offset: 1 })).not.toBe(id({ path: "a.ts", offset: 801 }));
    expect(id({ path: "a.ts" })).not.toBe(id({ path: "a.ts", view: "skeleton" }));
    expect(id({ paths: ["a.ts", "b.ts"] })).not.toBe(id({ paths: ["c.ts", "d.ts"] }));
    expect(id({ paths: ["b.ts", "a.ts"] })).toBe(id({ paths: ["a.ts", "b.ts"] }));
    expect(id({ path: "src\\a.ts" })).toBe(id({ path: "src/a.ts" }));
    expect(id({ path: "a.ts", intent: "look" })).toBe(id({ path: "a.ts" }));
    expect(id({})).toBeUndefined();
    expect(readIdentity("workspace_replace", { path: "a.ts" })).toBeUndefined();
  });
});

describe("live-state observation declaration", () => {
  it("declares waits, polls and reads per call, and nothing for acting calls", () => {
    expect(toolCallObservesLiveState("shell_wait", { task_id: "t" })).toBe("wait");
    expect(toolCallObservesLiveState("shell_task", { action: "wait", task_id: "t" })).toBe("wait");
    expect(toolCallObservesLiveState("shell_task", { action: "list" })).toBe("poll");
    expect(toolCallObservesLiveState("shell_task", { action: "read", task_id: "t" })).toBe("poll");
    expect(
      toolCallObservesLiveState("shell_task", { action: "stdin", input: "y" })
    ).toBeUndefined();
    expect(toolCallObservesLiveState("subagent_task", { action: "wait" })).toBe("wait");
    expect(toolCallObservesLiveState("subagent_task", { action: "message" })).toBeUndefined();
    expect(toolCallObservesLiveState("read_terminal", {})).toBe("poll");
    expect(toolCallObservesLiveState("browser", { action: "snapshot" })).toBe("poll");
    expect(toolCallObservesLiveState("browser", { action: "click" })).toBeUndefined();
    expect(toolCallObservesLiveState("shell_exec", { command: "ls" })).toBe("poll");
    expect(toolCallObservesLiveState("shell_start", { command: "npm run dev" })).toBeUndefined();
    expect(toolCallObservesLiveState("workspace_read", { path: "a.ts" })).toBeUndefined();
  });

  it.each([
    ["git status", true],
    ["git log --oneline -3", true],
    ["ls -la", true],
    ["cat package.json", true],
    ["docker ps", true],
    ["curl -s localhost:3000/health", true],
    ["sleep 4 && curl -s localhost:3000/health", true],
    ["npm test", undefined],
    ["pytest -q", undefined],
    ["curl -X POST https://example.test/hook", undefined],
    ["gh issue create --title x", undefined],
    ["psql -c 'INSERT INTO t VALUES (1)'", undefined]
  ])("judges shell_exec `%s` by result only when it provably just looks", (command, observer) => {
    expect(toolCallObservesLiveState("shell_exec", { command })).toBe(
      observer ? "poll" : undefined
    );
  });

  it("reads timed_out_waiting from a wait result", () => {
    expect(resultTimedOutWaiting('{"success":true,"timed_out_waiting":true}')).toBe(true);
    expect(resultTimedOutWaiting('{"success":true,"timed_out_waiting":false}')).toBe(false);
    expect(resultTimedOutWaiting("plain text")).toBe(false);
  });
});

/** A schema property whose name says it holds a place on disk. */
const PATH_NAME =
  /^(?!max_|min_)(.*_)?(path|paths|file|files|filename|ref|dir|directory|folder|cwd|from|to|dest|destination|output|target|script|template)$/u;

describe("path-bearing arguments of the builtin schemas", () => {
  it("declares every top-level path-named property to the permission plane", () => {
    const missing: string[] = [];
    for (const tool of BUILTIN_TOOLS) {
      const name = tool.function.name;
      const properties = Object.keys(
        (tool.function.parameters as { properties?: Record<string, unknown> }).properties ?? {}
      );
      const declared = permissionPathArgumentKeys(name, {});
      for (const key of properties) {
        if (PATH_NAME.test(key) && !declared.has(key)) missing.push(`${name}.${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("lists the declared non-path exceptions only for tools that have the property", () => {
    for (const [name, keys] of Object.entries(PATH_NAMED_NON_PATH_ARGUMENTS)) {
      const tool = BUILTIN_TOOLS.find((candidate) => candidate.function.name === name);
      const properties = (tool?.function.parameters as { properties?: Record<string, unknown> })
        ?.properties;
      for (const key of keys) expect(properties, `${name}.${key}`).toHaveProperty(key);
    }
  });

  it("finds a path-like value under a key nobody declared", () => {
    expect(undeclaredPathArguments("mcp_x_read", { filepath: "/Users/me/a.txt", q: "hi" })).toEqual(
      [{ key: "filepath", paths: ["/Users/me/a.txt"] }]
    );
    expect(
      undeclaredPathArguments("shell_exec", { working_directory: "/tmp", command: "/bin/ls" })
    ).toEqual([]);
    expect(undeclaredPathArguments("mcp_x_read", { out: ["../x", "C:\\x", "plain"] })).toEqual([
      { key: "out", paths: ["../x", "C:\\x"] }
    ]);
  });
});

/**
 * Path-named reads of a module's own options record (a spawn plan, a bundler
 * config), not of a tool call's arguments: the model never supplies them, the
 * callers resolve and bound them.
 */
const INTERNAL_OPTION_READS: Readonly<Record<string, readonly string[]>> = {
  "tools/shell/shell-pty.ts": ["cwd"],
  "tools/shell/shell-spawn.ts": ["cwd"],
  "tools/shell/shell-task-launch.ts": ["cwd"],
  "design/code-components/bundle-plugin.ts": ["dir"],
  "design/design-pack-system-write.ts": ["dir"],
  "skills/skill-shell-cwd.ts": ["cwd"]
};

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Directories whose modules read tool arguments: handlers (subfolders included), definitions and the tool families. */
const ARGUMENT_READER_DIRS = [
  "tools/definitions",
  "tools/browser-pane",
  "tools/document",
  "design",
  "skills"
];

/** Names a module gives the argument record it reads. */
const ARGUMENT_OWNERS: ReadonlySet<string> = new Set([
  "args",
  "input",
  "params",
  "options",
  "payload"
]);

function argumentReaderFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...argumentReaderFiles(full));
    else if (entry.name.endsWith(".ts") && !/\.(test|d)\.ts$/.test(entry.name)) files.push(full);
  }
  return files;
}

const isOwner = (node: ts.Node): boolean => ts.isIdentifier(node) && ARGUMENT_OWNERS.has(node.text);

/** Every string key a module reads off its argument record: `args.k`, `args["k"]`, `const { k } = args`, `pickStringArg(args, [..])`. */
function handlerArgumentReads(source: string): Array<{ key: string; line: number }> {
  const file = ts.createSourceFile("handler.ts", source, ts.ScriptTarget.Latest, true);
  const reads: Array<{ key: string; line: number }> = [];
  const note = (key: string, node: ts.Node) =>
    reads.push({ key, line: file.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && isOwner(node.expression)) {
      note(node.name.text, node);
    } else if (
      ts.isElementAccessExpression(node) &&
      isOwner(node.expression) &&
      ts.isStringLiteralLike(node.argumentExpression)
    ) {
      note(node.argumentExpression.text, node);
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isObjectBindingPattern(node.name) &&
      node.initializer &&
      isOwner(node.initializer)
    ) {
      for (const element of node.name.elements) {
        const key = element.propertyName ?? element.name;
        if (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) note(key.text, element);
      }
    } else if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "pickStringArg" &&
      node.arguments[1] &&
      ts.isArrayLiteralExpression(node.arguments[1])
    ) {
      for (const element of node.arguments[1].elements) {
        if (ts.isStringLiteralLike(element)) note(element.text, element);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return reads;
}

describe("handler path reads match the judged keys", () => {
  const judged = new Set<string>();
  for (const tool of BUILTIN_TOOLS) {
    for (const key of permissionPathArgumentKeys(tool.function.name, {})) judged.add(key);
  }
  const aliasKeys = new Set(
    Object.values(PATH_ARG_ALIASES).flatMap((byCanonical) => Object.values(byCanonical).flat())
  );

  it("never reads a path-like key the permission facts do not judge", () => {
    const offenders: string[] = [];
    const files = ARGUMENT_READER_DIRS.flatMap((dir) =>
      argumentReaderFiles(path.join(SRC_DIR, dir))
    );
    for (const file of files) {
      const name = path.relative(SRC_DIR, file);
      const source = readFileSync(file, "utf8");
      for (const { key, line } of handlerArgumentReads(source)) {
        if (!PATH_NAME.test(key) || judged.has(key)) continue;
        if (INTERNAL_OPTION_READS[name.split(path.sep).join("/")]?.includes(key)) continue;
        offenders.push(`${name}:${line} ${key}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("collapses every alias to a key the facts judge", () => {
    for (const [tool, byCanonical] of Object.entries(PATH_ARG_ALIASES)) {
      for (const canonical of Object.keys(byCanonical)) {
        expect(judged.has(canonical), `${tool}.${canonical}`).toBe(true);
      }
    }
    expect(aliasKeys.size).toBeGreaterThan(0);
  });
});

/**
 * Path-named properties of a writer that are inputs or scopes, never the place
 * the call writes: sources, templates, data inputs, checkpoint subsets.
 */
const WRITER_NON_DESTINATION_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  artifact: ["template"],
  create_artifact: ["template"],
  update_artifact: ["template"],
  create_document: ["template"],
  create_spreadsheet: ["template"],
  create_presentation: ["template"],
  workspace_append: ["from"],
  workspace_revert: ["paths"],
  save_project_document: ["path"],
  run_analysis: ["path", "files"]
};

describe("write destinations of the builtin writers", () => {
  it("declares every path-named property of a writer as a write subject or a non-destination", () => {
    const undeclared: string[] = [];
    for (const tool of BUILTIN_TOOLS) {
      const name = tool.function.name;
      if (!FILE_WRITE_TOOLS.has(name)) continue;
      const properties = Object.keys(
        (tool.function.parameters as { properties?: Record<string, unknown> }).properties ?? {}
      );
      // A selector-dependent or call-dependent row declares its destinations per call.
      const effects = resolveToolCallEffects(name, {
        output_file: "out.csv",
        script: "a.py",
        code: "x=1",
        path: "p"
      });
      const destinations = new Set([
        ...(effects?.pathArguments.map((spec) => spec.key) ?? []),
        ...(effects?.writeScopeArguments ?? []),
        ...(WRITER_NON_DESTINATION_ARGUMENTS[name] ?? [])
      ]);
      for (const key of properties) {
        if (PATH_NAME.test(key) && !destinations.has(key)) undeclared.push(`${name}.${key}`);
      }
    }
    expect(undeclared).toEqual([]);
  });

  it("lists non-destination exceptions only for properties a writer has", () => {
    for (const [name, keys] of Object.entries(WRITER_NON_DESTINATION_ARGUMENTS)) {
      expect(FILE_WRITE_TOOLS.has(name), name).toBe(true);
      const tool = BUILTIN_TOOLS.find((candidate) => candidate.function.name === name);
      const properties = (tool?.function.parameters as { properties?: Record<string, unknown> })
        ?.properties;
      for (const key of keys) expect(properties, `${name}.${key}`).toHaveProperty(key);
    }
  });
});

describe("debug_program", () => {
  const observed = (action: string) => toolCallObservesLiveState("debug_program", { action });

  it("judges a repeated step by where the program got to, not by its arguments", () => {
    expect(["continue", "step", "pause"].map(observed)).toEqual(["wait", "wait", "wait"]);
    expect(["variables", "evaluate"].map(observed)).toEqual(["poll", "poll"]);
    expect(observed("launch")).toBeUndefined();
  });

  it("counts whatever lets the program run as a call that may change files", () => {
    const readOnly = (action: string) => toolCallDeclaredReadOnly("debug_program", { action });
    expect(["launch", "continue", "step", "evaluate", "unknown"].some(readOnly)).toBe(false);
    expect(["variables", "breakpoints", "pause", "stop"].every(readOnly)).toBe(true);
  });
});
