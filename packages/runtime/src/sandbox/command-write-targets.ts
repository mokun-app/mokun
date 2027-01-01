import {
  commandPaths,
  parseCommand,
  type CommandPath,
  type CommandWord,
  type SimpleCommand
} from "./command-path-segments.js";

/** Words that change or delete every path argument they are given. */
const WRITES_ARGS = new Set(
  "rm rmdir unlink shred touch mkdir truncate chmod chown chgrp mkfifo mv tee dd".split(" ")
);
/** Words that write to the last argument (or `-t`), reading the others. */
const WRITES_LAST = new Set("cp ln install rsync".split(" "));
/**
 * Words that run code or edit in ways text cannot follow: a path anywhere in
 * their arguments counts as a write target. Deliberately wide.
 */
const OPAQUE = new Set(
  "sh bash zsh eval xargs python python3 node ruby deno bun php osascript perl patch ed ex vi vim nano emacs open curl wget tar unzip".split(
    " "
  )
);
const GIT_WRITES = new Set(
  "checkout restore apply am reset clean rm mv stash merge pull rebase cherry-pick revert commit switch".split(
    " "
  )
);
const WRAPPERS = new Set("sudo env command nohup time exec nice builtin".split(" "));
const FIND_EXEC = new Set(["-exec", "-execdir", "-ok", "-okdir"]);
const FIND_WRITE = new Set(["-fprint", "-fprint0", "-fprintf", "-fls"]);

type Inside = (path: CommandPath) => boolean;

function isFlag(word: CommandWord): boolean {
  return word.text.startsWith("-");
}

/** The words after the verb, skipping wrappers and `NAME=value` assignments. */
function verbAndArgs(words: CommandWord[]): { verb: string; args: CommandWord[] } {
  let i = 0;
  while (i < words.length) {
    const word = words[i]!;
    if (WRAPPERS.has(word.text) || word.glued || words[i + 1]?.glued) i++;
    else break;
  }
  return { verb: words[i]?.text ?? "", args: words.slice(i + 1) };
}

function inPlaceEdit(args: CommandWord[]): boolean {
  return args.some((arg) => arg.text === "--in-place" || /^-[a-z]*i/u.test(arg.text));
}

function findTargets(args: CommandWord[]): CommandWord[] {
  const start = args.findIndex((arg) => /^[-!(]/u.test(arg.text));
  const roots = args.slice(0, start < 0 ? args.length : start);
  if (start < 0) return [];
  const rest = args.slice(start);
  const out: CommandWord[] = [];
  rest.forEach((word, i) => {
    if (word.text === "-delete") out.push(...roots);
    if (FIND_WRITE.has(word.text) && rest[i + 1]) out.push(rest[i + 1]!);
    if (FIND_EXEC.has(word.text) && rest[i + 1]) {
      const sub = verbAndArgs(rest.slice(i + 1));
      if (WRITES_ARGS.has(sub.verb) || WRITES_LAST.has(sub.verb) || OPAQUE.has(sub.verb)) {
        out.push(...roots, ...sub.args);
      }
    }
  });
  return out;
}

/** The arguments of one simple command that it writes (or, run through `OPAQUE` words, may write). */
function writeTargets(command: SimpleCommand): CommandWord[] {
  const { verb, args } = verbAndArgs(command.words);
  const operands = args.filter((arg) => !isFlag(arg));
  if (WRITES_ARGS.has(verb)) return operands;
  if (WRITES_LAST.has(verb)) {
    const at = args.findIndex((arg) => arg.text === "-t" || arg.text === "--target-directory");
    const dest = at >= 0 ? args[at + 1] : operands.at(-1);
    return dest ? [dest] : [];
  }
  if (verb === "sed") return inPlaceEdit(args) ? operands : [];
  if (verb === "find") return findTargets(args);
  if (verb === "git") {
    const upToPathspec = args.slice(0, args.findIndex((arg) => arg.text === "--") + 1 || undefined);
    return upToPathspec.some((arg) => GIT_WRITES.has(arg.text)) ? operands : [];
  }
  return OPAQUE.has(verb) ? args : [];
}

/**
 * Whether a command line writes inside a protected folder: a redirection
 * target, an `-i` file, the destination of `cp` / `mv`, the target of `rm` /
 * `touch` / `mkdir` / `tee`, a `find -delete` / mutating `-exec`, or a path
 * handed to something that runs code. Reading from the folder (`cat`, `ls`,
 * `grep`, `cp agents/a.md .`, `git diff -- …`) is not a write.
 */
export function commandWritesInside(command: string, inside: Inside): boolean {
  return parseCommand(command).some((simple) => {
    const targets = [...simple.redirects, ...writeTargets(simple)];
    if (targets.some((word) => word.paths.some(inside))) return true;
    // An argument that is itself a command line or code (`bash -c "…"`, `python -c "…"`).
    const { verb, args } = verbAndArgs(simple.words);
    return OPAQUE.has(verb) && args.some((arg) => commandPaths(arg.text).some(inside));
  });
}

/**
 * Whether a command line plainly changes or deletes a path `inside` matches: what
 * `commandWritesInside` finds without the words that only may (`python ../tool.py`).
 * Relative words are read from `startDirectory`.
 */
export function commandPlainlyWrites(
  command: string,
  startDirectory: string,
  inside: Inside
): boolean {
  return parseCommand(command, startDirectory).some((simple) => {
    const opaque = OPAQUE.has(verbAndArgs(simple.words).verb);
    const targets = [...simple.redirects, ...(opaque ? [] : writeTargets(simple))];
    return targets.some((word) => word.paths.some(inside));
  });
}
