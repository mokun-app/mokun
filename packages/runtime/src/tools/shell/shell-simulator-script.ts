/**
 * Whether a command line only builds and tests the project for the iOS
 * simulator and looks at the result there: the one operation whose usual form
 * is a short script, not one command (name the device, build into a log, pick
 * the errors out of it, install, start, take a picture).
 *
 * Every command of the script must be known here, every word of it covered,
 * and every file it writes or reads outside the sandbox must lie in Mokun's
 * scratch or screenshot folder of the project with links followed: the sandbox lets a script
 * plant a link in the workspace, and this line runs without it.
 *
 * Not covered on purpose: a real device, the Mac itself as destination (that
 * runs the tests unsandboxed on the user's desktop, and building for it works
 * inside), archives and signing, plugin validation switched off, `simctl
 * spawn`, `erase`, `delete`, `openurl`, and any interpreter beside them.
 */

import path from "node:path";

import { canonicalizeSandboxPath } from "../../sandbox/cache-paths.js";
import { parseShell, type ShellUnit } from "../../sandbox/shell/shell-parse.js";
import { workspaceRelativeFile } from "./shell-runner-hazards.js";
import { isResultFilter } from "./shell-result-filters.js";
import { physicalPath } from "./shell-workspace-removal.js";

/** The name the chat grant carries. */
export const SIMULATOR_OPERATION = "xcodebuild, simctl";

interface Place {
  /** The workspace, links followed. */
  root: string;
  /** Where the line starts. */
  cwd: string;
}
type WordCheck = (word: string, place: Place) => boolean;

const isWithin = (folder: string, target: string): boolean =>
  target === folder || target.startsWith(`${folder}${path.sep}`);

/** A scheme, target, bundle id, device name or test name. */
const isPlainName: WordCheck = (word) => /^[\p{L}\p{N}_][\p{L}\p{N}\p{M}_.,()/ -]*$/u.test(word);
const isCount: WordCheck = (word) => /^\d+$/.test(word);
const isSwitch: WordCheck = (word) => word === "YES" || word === "NO";
const isProject: WordCheck = (word, place) =>
  workspaceRelativeFile(word) && isWithin(place.root, physicalPath(place.cwd, word));
const DESTINATION_KEYS: ReadonlySet<string> = new Set(["id", "name", "OS", "arch"]);
const isSimulatorDestination: WordCheck = (word, place) => {
  const [platform, ...rest] = word.replace(/^generic\//, "").split(",");
  return (
    platform === "platform=iOS Simulator" &&
    rest.every((part) => {
      const [key = "", value = "", ...more] = part.split("=");
      return DESTINATION_KEYS.has(key) && isPlainName(value, place) && more.length === 0;
    })
  );
};
/** Folders of the project a script may write: `.mokun` itself also holds hooks and settings. */
const OWN_FOLDERS = ["tmp", "verify-screenshots"];
const isOwnFile: WordCheck = (word, place) => {
  if (!workspaceRelativeFile(word) && !path.isAbsolute(word)) return false;
  const target = physicalPath(place.cwd, word);
  return OWN_FOLDERS.some((folder) => isWithin(path.join(place.root, ".mokun", folder), target));
};

const BUILD_ACTIONS: ReadonlySet<string> = new Set([
  "build",
  "test",
  "build-for-testing",
  "test-without-building",
  "clean",
  "analyze"
]);
const BUILD_VIEWS: ReadonlySet<string> = new Set(["-list", "-showBuildSettings", "-version"]);
const BUILD_FLAGS: ReadonlySet<string> = new Set([
  ...BUILD_VIEWS,
  "-showdestinations",
  "-quiet",
  "-json",
  "-hideShellScriptEnvironment"
]);
const BUILD_VALUES: Readonly<Record<string, WordCheck>> = {
  "-project": isProject,
  "-workspace": isProject,
  "-scheme": isPlainName,
  "-target": isPlainName,
  "-configuration": isPlainName,
  "-testPlan": isPlainName,
  "-sdk": (word) => word === "iphonesimulator",
  "-destination": isSimulatorDestination,
  "-destination-timeout": isCount,
  "-derivedDataPath": isOwnFile,
  "-resultBundlePath": isOwnFile,
  "-parallel-testing-enabled": isSwitch,
  "-maximum-parallel-testing-workers": isCount
};
const TEST_SELECTION = /^-(?:only|skip)-testing:(.+)$/;
/** Settings that only take signing or extra slices away. */
const BUILD_SETTINGS: ReadonlySet<string> = new Set([
  "CODE_SIGNING_ALLOWED=NO",
  "CODE_SIGNING_REQUIRED=NO",
  "CODE_SIGN_IDENTITY=",
  "CODE_SIGN_IDENTITY=-",
  "ONLY_ACTIVE_ARCH=YES"
]);

function xcodebuildCovered(args: readonly string[], place: Place): boolean {
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]!;
    const selected = TEST_SELECTION.exec(arg)?.[1];
    if (selected !== undefined ? isPlainName(selected, place) : BUILD_SETTINGS.has(arg)) continue;
    seen.add(arg);
    if (BUILD_ACTIONS.has(arg) || BUILD_FLAGS.has(arg)) continue;
    const check = Object.hasOwn(BUILD_VALUES, arg) ? BUILD_VALUES[arg] : undefined;
    const value = args[(i += 1)];
    if (!check || value === undefined || !check(value, place)) return false;
  }
  // Without a destination xcodebuild picks one itself, a connected phone among them.
  const onlyLooks =
    [...BUILD_VIEWS].some((view) => seen.has(view)) &&
    ![...BUILD_ACTIONS].some((action) => seen.has(action));
  return onlyLooks || seen.has("-destination");
}

const isDevice: WordCheck = (word, place) =>
  word !== "all" && word !== "unavailable" && isPlainName(word, place);
const isBundle: WordCheck = (word) => /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(word);
const isWord: WordCheck = (word) => /^[a-z][a-z_-]*$/.test(word);
const is =
  (...allowed: string[]): WordCheck =>
  (word) =>
    allowed.includes(word);

/** `simctl <verb>` → the words that follow it, in order; each of `optional` may be left out. */
const SIMCTL: Readonly<Record<string, { words: WordCheck[]; optional?: WordCheck[] }>> = {
  list: {
    words: [],
    optional: [is("devices", "runtimes", "devicetypes"), is("available", "booted")]
  },
  boot: { words: [isDevice] },
  bootstatus: { words: [isDevice], optional: [is("-b")] },
  shutdown: { words: [isDevice] },
  install: { words: [isDevice, isOwnFile] },
  launch: { words: [isDevice, isBundle] },
  terminate: { words: [isDevice, isBundle] },
  get_app_container: { words: [isDevice, isBundle], optional: [is("app", "data", "groups")] },
  io: { words: [isDevice, is("screenshot"), isOwnFile] },
  ui: {
    words: [isDevice, is("appearance", "content_size", "increase_contrast")],
    optional: [isWord]
  }
};

function simctlCovered(args: readonly string[], place: Place): boolean {
  const [verb = "", ...given] = args;
  // What follows the app's id is handed to the app, which runs inside the simulator.
  const rest = verb === "launch" ? given.slice(0, 2) : given;
  const shape = Object.hasOwn(SIMCTL, verb) ? SIMCTL[verb] : undefined;
  if (!shape || rest.length < shape.words.length) return false;
  const checks = [...shape.words, ...(shape.optional ?? [])];
  return rest.length <= checks.length && rest.every((word, i) => checks[i]!(word, place));
}

/** Commands around the builds: they report, stop the script or make the folder for the log. */
const AROUND: Readonly<Record<string, (args: readonly string[], place: Place) => boolean>> = {
  set: (args) => /^(?:-o pipefail|-e|-u|-eu|-euo pipefail|-eo pipefail)$/.test(args.join(" ")),
  echo: () => true,
  true: (args) => args.length === 0,
  exit: (args) => args.length <= 1 && args.every((arg) => isCount(arg, { root: "", cwd: "" })),
  sleep: (args) => args.length === 1 && /^\d{1,2}$/.test(args[0]!),
  ls: (args, place) =>
    args.length > 0 && args.every((arg) => /^-[a-zA-Z]+$/.test(arg) || isOwnFile(arg, place)),
  mkdir: (args, place) =>
    args[0] === "-p" && args.length > 1 && args.slice(1).every((arg) => isOwnFile(arg, place))
};

/** A filter of `shell-result-filters` whose last words may name logs in Mokun's own folder. */
function readsOwnLogs(words: readonly string[], place: Place): boolean {
  const files = words.length - words.findLastIndex((word) => !isOwnFile(word, place)) - 1;
  return files > 0 && isResultFilter(words.slice(0, words.length - files));
}

/** The words of a command, its output sent nowhere but into Mokun's own folder; undefined otherwise. */
function wordsWithin(unit: ShellUnit, place: Place): string[] | undefined {
  const words: string[] = [];
  for (const word of unit.words) {
    // `$?` is the one value a script of this kind prints.
    if (word.expands && !(unit.words[0]?.text === "echo" && isStatusText(unit, word))) {
      return undefined;
    }
    if (word.role === "redirect") {
      if (!/^(?:\d?>>?|&>>?|\d?>&\d)$/.test(word.text)) return undefined;
    } else if (word.role === "target") {
      if (word.text !== "/dev/null" && !isOwnFile(word.text, place)) return undefined;
    } else if (word.role === "name" || word.role === "arg") {
      words.push(word.text);
    } else return undefined;
  }
  return words;
}

function isStatusText(unit: ShellUnit, word: { start: number; end: number }): boolean {
  const raw = unit.text.slice(word.start - unit.start, word.end - unit.start);
  return !/[$`*?[{~]/.test(raw.replaceAll("$?", ""));
}

type Verdict = "operation" | "around" | undefined;

function verdictOf(unit: ShellUnit, place: Place): Verdict {
  if (unit.kind !== "command" || unit.connector === "&" || unit.connector === "|&")
    return undefined;
  const words = wordsWithin(unit, place);
  const [name = "", ...args] = words ?? [];
  if (!words || name === "") return undefined;
  if (isResultFilter(words) && unit.connector === "|") return "around";
  if (unit.connector === "|") return undefined;
  if (name === "xcodebuild") return xcodebuildCovered(args, place) ? "operation" : undefined;
  if (name === "xcrun") {
    return args[0] === "simctl" && simctlCovered(args.slice(1), place) ? "operation" : undefined;
  }
  const around = Object.hasOwn(AROUND, name) ? AROUND[name] : undefined;
  return around?.(args, place) || readsOwnLogs(words, place) ? "around" : undefined;
}

/** Names no program reads, which a script sets to a device, an app or a scheme. */
const DEVICE_VARIABLES: ReadonlySet<string> = new Set([
  "UDID",
  "SIM",
  "SIM_ID",
  "SIM_UDID",
  "DEVICE",
  "DEVICE_ID",
  "BUNDLE",
  "BUNDLE_ID",
  "APP_ID",
  "SCHEME"
]);
const PLAIN_ASSIGNMENT = /^([A-Z_]+)=(["']?)([A-Za-z0-9.-]+)\2$/;

/** The script with its device variables written out, or undefined when one is set twice. */
function withDeviceWrittenOut(command: string): string | undefined {
  const values = new Map<string, string>();
  const rest: string[] = [];
  for (const line of command.split("\n")) {
    const [, name, , value] = PLAIN_ASSIGNMENT.exec(line.trim()) ?? [];
    if (!name || !value || !DEVICE_VARIABLES.has(name)) rest.push(line);
    else if (values.has(name)) return undefined;
    else values.set(name, value);
  }
  let text = rest.join("\n");
  for (const [name, value] of values) {
    text = text.replace(new RegExp(`\\$(?:${name}\\b|\\{${name}\\})`, "g"), value);
  }
  return text;
}

export function isSimulatorScript(command: string, workspaceRoot: string, cwd?: string): boolean {
  const text = withDeviceWrittenOut(command);
  const parse = text === undefined ? undefined : parseShell(text);
  if (!parse?.ok || parse.heredocs.length > 0) return false;
  if (parse.nests.some((nest) => nest.kind !== "group")) return false;
  const root = canonicalizeSandboxPath(path.resolve(workspaceRoot));
  const place = { root, cwd: canonicalizeSandboxPath(path.resolve(cwd ?? workspaceRoot)) };
  if (!isWithin(place.root, place.cwd)) return false;
  // Nothing may run beside the script: a `&` at the end belongs to no unit.
  if (/&\s*(?:\}|#|$)/.test(text!.replace(/&&/g, ""))) return false;
  const verdicts = parse.units.map((unit) => verdictOf(unit, place));
  return verdicts.includes("operation") && !verdicts.includes(undefined);
}
