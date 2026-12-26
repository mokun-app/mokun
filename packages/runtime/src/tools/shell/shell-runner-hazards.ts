/**
 * The test / lint / build runners whose options can load code from outside the
 * project: a stored runner grant must not cover such a call.
 */

import path from "node:path";

import { shellWords } from "../../sandbox/shell/shell-words.js";
import {
  expandsToUnknownText,
  hasHazardousOption,
  type OptionHazards
} from "./shell-option-hazards.js";
import { ENV_ASSIGNMENT_RE } from "./shell-read-only.js";

/** `-p no:<plugin>` switches a plugin off: nothing is loaded. */
const PLUGIN_OFF_RE = /^no:[A-Za-z0-9_.-]+$/;
/** A config file inside the workspace is repo code, like the test files themselves; inline JSON, `~`, absolute and `..` paths are not. */
const WORKSPACE_FILE_RE = /^(?![\\/~])[A-Za-z0-9_@.][A-Za-z0-9_@./\\-]*$/;
export const workspaceRelativeFile = (value: string): boolean =>
  WORKSPACE_FILE_RE.test(value) && !value.split(/[\\/]/).includes("..");
const CONFIG_FILE_VALUE = [{ long: "config", short: "c", ok: workspaceRelativeFile }] as const;

/**
 * Options of the test / lint / build runners that load code or a program
 * named by the argv (plugins, configs, setup files, test environments). A
 * runner allow rule covers a call only when none is present; the repo's own
 * code behind the default config stays covered. Path-valued options
 * (`--root`, `-project`) are judged by where their value points.
 */
const JEST_LOADERS: OptionHazards = {
  long: [
    "config",
    "globalSetup",
    "global-setup",
    "globalTeardown",
    "global-teardown",
    "setupFiles",
    "setup-files",
    "setupFilesAfterEnv",
    "setup-files-after-env",
    "testEnvironment",
    "test-environment",
    "testRunner",
    "test-runner",
    "preset",
    "transform",
    "reporters",
    "resolver",
    "runner",
    "snapshotResolver",
    "snapshot-resolver",
    "testSequencer",
    "test-sequencer",
    "watchPlugins",
    "watch-plugins"
  ].map((name) => [name, name.length] as const),
  short: "c"
};
export const RUNNER_OPTION_HAZARDS: Readonly<Record<string, OptionHazards>> = {
  pytest: {
    long: [["override-ini", 3]],
    short: "pco",
    safeValues: [{ short: "p", ok: (value) => PLUGIN_OFF_RE.test(value) }]
  },
  jest: { ...JEST_LOADERS, safeValues: CONFIG_FILE_VALUE },
  vitest: {
    safeValues: CONFIG_FILE_VALUE,
    long: [
      ["config", 3],
      ["globalSetup", 11],
      ["setupFiles", 10],
      ["environment", 11]
    ],
    short: "c"
  },
  tsc: { long: [] },
  eslint: {
    long: [
      ["plugin", 6],
      ["rulesdir", 8],
      ["parser", 6],
      ["resolve-plugins-relative-to", 27],
      ["config", 6],
      ["init", 4]
    ],
    short: "c",
    safeValues: CONFIG_FILE_VALUE
  },
  prettier: {
    long: [
      ["plugin", 6],
      ["plugin-search-dir", 17],
      ["config", 6]
    ]
  },
  mypy: {
    long: [
      ["config-file", 3],
      ["python-executable", 3],
      ["shadow-file", 3]
    ]
  },
  black: { long: [] },
  flake8: {
    long: [
      ["config", 3],
      ["append-config", 3]
    ]
  },
  rubocop: {
    long: [
      ["require", 3],
      ["plugin", 3],
      ["config", 3]
    ],
    short: "rc"
  },
  swiftlint: { long: [] },
  "golangci-lint": { long: [["config", 6]], short: "c" },
  xcodebuild: { long: [], single: ["-xcconfig", "-toolchain", "-testPlan"] },
  ruff: { long: [] },
  dotnet: {
    long: [
      ["test-adapter-path", 17],
      ["settings", 8]
    ]
  }
};

/** An argument value naming a place outside the workspace: absolute elsewhere, `~`, or a `..` climb. */
function pointsOutsideWorkspace(arg: string, workspaceRoot: string | undefined): boolean {
  const value = arg.startsWith("-") ? arg.slice(arg.indexOf("=") + 1) : arg;
  if (arg.startsWith("-") && !arg.includes("=")) return false;
  if (value.startsWith("~")) return true;
  const absolute = path.isAbsolute(value);
  if (!absolute && !value.split(/[\\/]/).includes("..")) return false;
  if (workspaceRoot === undefined) return true;
  const relative = path.relative(workspaceRoot, path.resolve(workspaceRoot, value));
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative);
}

/** `dotnet test /p:Name=value`: MSBuild's slash switch, not a path, while the value names no path. */
function isMsbuildPropertySwitch(program: string, text: string): boolean {
  return program === "dotnet" && /^\/(?:p|property):[A-Za-z0-9_.]+=[^/\\~$`]*$/i.test(text);
}

/**
 * True when a segment runs a known runner with a loader option, an argument
 * outside the workspace, or an expansion that could spell either — a stored
 * runner grant must not cover it.
 */
export function runnerCallLoadsForeignCode(segment: string, workspaceRoot?: string): boolean {
  const words = shellWords(segment);
  const first = words.find((word) => !ENV_ASSIGNMENT_RE.test(word.text));
  if (!first) return false;
  const program = first.text.slice(first.text.lastIndexOf("/") + 1);
  if (!Object.hasOwn(RUNNER_OPTION_HAZARDS, program)) return false;
  const args = words.slice(words.indexOf(first) + 1);
  if (args.some(expandsToUnknownText)) return true;
  const texts = args.map((word) => word.text);
  return (
    hasHazardousOption(texts, RUNNER_OPTION_HAZARDS[program]) ||
    texts.some(
      (text) =>
        !isMsbuildPropertySwitch(program, text) && pointsOutsideWorkspace(text, workspaceRoot)
    )
  );
}
