/**
 * The commands the user refused since they last wrote. A refusal is about what
 * the command does: a near copy of it (another flag, another order, without
 * the wish to leave the sandbox) is asked again, although the sandbox, the
 * allowed list or the approval mode would run it without a question. A file the
 * user would not let `rm` delete is not deleted with the file tool either, and
 * the other way round.
 */

import type { PermissionResolution } from "../contracts/permission-types.js";
import { expandShellCommandSegments } from "../sandbox/shell/shell-command-segments.js";
import { parseShell } from "../sandbox/shell/shell-parse.js";
import { commandLineWords, commandOf } from "../sandbox/shell/shell-safety-commands.js";
import { segmentIsInspectOnly } from "../tools/shell/shell-read-only.js";

/** Refused commands remembered, newest last. @provenance cap */
const REFUSED_COMMANDS_MAX = 64;

/** One program of a line and what it is pointed at; a script counts by its lines. */
interface Doing {
  program: string;
  objects: ReadonlySet<string>;
}

const linesOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim().replace(/^\.\/(?=.)|(?<=.)\/$/g, ""))
    .filter(Boolean);

/** What a line does beyond looking. */
function doingsOf(command: string): Doing[] {
  const { heredocs } = parseShell(command);
  return expandShellCommandSegments(command, { heredocBodies: "shell-fed" }).flatMap((segment) => {
    const call = segmentIsInspectOnly(segment) ? null : commandOf(commandLineWords(segment));
    if (!call) return [];
    const fed = heredocs.filter((doc) => doc.hosts.some((host) => segment.startsWith(host)));
    const objects = call.args.filter((arg) => !arg.startsWith("-"));
    return [
      {
        program: call.word,
        objects: new Set([...objects, ...fed.map((doc) => doc.body)].flatMap(linesOf))
      }
    ];
  });
}

/** The same program, pointed at mostly the same: more than half of what the shorter call names. */
function alike(a: Doing, b: Doing): boolean {
  if (a.program !== b.program) return false;
  const shorter = Math.min(a.objects.size, b.objects.size);
  if (shorter === 0) return a.objects.size === b.objects.size;
  return [...a.objects].filter((object) => b.objects.has(object)).length * 2 > shorter;
}

/** What the file tool's delete amounts to. */
const removalOf = (paths: readonly string[]): Doing => ({
  program: "rm",
  objects: new Set(paths.flatMap(linesOf))
});

/** One path holds or is the other, however each is spelled: absolute, from the project, or after a `cd`. */
function samePlace(a: string, b: string): boolean {
  const [x, y] = [`/${a}/`, `/${b}/`].map((path) => path.replace(/\/+/g, "/")) as [string, string];
  return x.includes(y) || y.includes(x);
}

const removes = (doing: Doing, removal: Doing): boolean =>
  doing.program === removal.program &&
  [...doing.objects].some((object) => [...removal.objects].some((path) => samePlace(object, path)));

export class RefusedCommands {
  private refused: Doing[] = [];

  /** Only the user's own no counts: a question that ended without one refuses nothing. */
  noteAnswer(command: string, answer: PermissionResolution): void {
    if (!command || (!answer.allowed && answer.code !== "user_denied")) return;
    const doings = doingsOf(command);
    this.refused = this.refused.filter((old) => !doings.some((doing) => alike(old, doing)));
    if (!answer.allowed) this.refused = [...this.refused, ...doings].slice(-REFUSED_COMMANDS_MAX);
  }

  /** The same for a delete with the file tool. */
  noteRemoval(paths: readonly string[], answer: PermissionResolution): void {
    if (paths.length === 0 || (!answer.allowed && answer.code !== "user_denied")) return;
    const removal = removalOf(paths);
    this.refused = this.refused.filter((old) => !removes(old, removal));
    if (!answer.allowed) this.refused = [...this.refused, removal].slice(-REFUSED_COMMANDS_MAX);
  }

  /** The delete would remove what the user refused to have removed since they last wrote. */
  coversRemoval(paths: readonly string[]): boolean {
    const removal = removalOf(paths);
    return this.refused.some((old) => removes(old, removal));
  }

  /** The user wrote again: what they refused before may be what they want now. */
  userWrote(): void {
    this.refused = [];
  }

  /** The line does again what the user refused since they last wrote. */
  covers(command: string): boolean {
    if (this.refused.length === 0) return false;
    return doingsOf(command).some((doing) => this.refused.some((old) => alike(old, doing)));
  }
}
