import { accessSync, constants, realpathSync, statSync } from "node:fs";
import path from "node:path";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import {
  expandShellCommandSegments,
  expandShellPath,
  segmentCommandWord
} from "../shell/shell-command-segments.js";
import { commandLineWords, commandOf } from "../shell/shell-safety-commands.js";
import { SEATBELT_WITHHELD_SERVICE_CLIENTS } from "./profile-generator.js";

/** Where a command line runs: the folder its relative words start from and the PATH its bare words search. */
export interface CommandLaunchScope {
  cwd: string;
  pathEnv?: string | undefined;
}

/** A path inside an application bundle's executable folder (`Foo.app/Contents/MacOS/<file>`). */
function isBundleExecutable(file: string): boolean {
  const parts = file.split(/[\\/]+/u).map((part) => part.toLowerCase());
  return parts.some(
    (part, i) =>
      part.endsWith(".app") &&
      parts[i + 1] === "contents" &&
      parts[i + 2] === "macos" &&
      i + 3 < parts.length
  );
}

function realpathOrSelf(file: string): string {
  try {
    return realpathSync(file);
  } catch (error) {
    noteSuppressedError("withheld-service-clients.realpath", error, "probe");
    return file;
  }
}

function isExecutableFile(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch (error) {
    noteSuppressedError("withheld-service-clients.isExecutableFile", error, "probe");
    return false;
  }
}

/** The file a program word names the way the shell would find it: a path as spelled, else the first executable on PATH. */
function programFile(word: string, scope: CommandLaunchScope): string | undefined {
  if (word.includes("/")) return path.resolve(scope.cwd, expandShellPath(word));
  return (scope.pathEnv ?? "")
    .split(path.delimiter)
    .filter((dir) => path.isAbsolute(dir))
    .map((dir) => path.join(dir, word))
    .find(isExecutableFile);
}

function programIsBundleExecutable(word: string, scope: CommandLaunchScope): boolean {
  const file = programFile(word, scope);
  return (
    file !== undefined && (isBundleExecutable(file) || isBundleExecutable(realpathOrSelf(file)))
  );
}

/**
 * The command starts a client of a service the Seatbelt profile withholds:
 * `open` (LaunchServices), or any program whose executable lies in an
 * application bundle. Every GUI binary registers with WindowServer when it
 * starts and aborts without it, which macOS reports to the user as a crash
 * dialog, so the spawn plan decides from the command and its files, before
 * anything runs. A here-document another program reads is its data: a Python
 * line `open(path)` starts nothing.
 */
export function launchesWithheldServiceClient(command: string, scope: CommandLaunchScope): boolean {
  let cwd = scope.cwd;
  for (const segment of expandShellCommandSegments(command, { heredocBodies: "shell-fed" })) {
    if (SEATBELT_WITHHELD_SERVICE_CLIENTS.has(segmentCommandWord(segment))) return true;
    const words = commandLineWords(segment);
    const line = commandOf(words);
    if (!line) continue;
    if (line.word === "cd" && line.args[0]) {
      cwd = path.resolve(cwd, expandShellPath(line.args[0]));
      continue;
    }
    const head = words[words.length - line.argWords.length - 1];
    if (head && programIsBundleExecutable(head.text, { ...scope, cwd })) return true;
  }
  return false;
}
