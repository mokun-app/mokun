/**
 * The content an agent's trust digest pins beyond its own file: what a named
 * skill says and the script file a `script` command runs. A repository can
 * change either after the user consented, so consent that only knew the skill
 * id or the command string would still hold for different code.
 */

import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

import { splitShellCommandSegments } from "../../sandbox/shell/shell-command-segments.js";
import { shellWords } from "../../sandbox/shell/shell-words.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/** Content hashes of a definition's skills (by id) and of the files its script command names. */
export interface AgentTrustContent {
  skills?: Record<string, string>;
  script?: string;
}

/**
 * Files one script command contributes to the digest.
 * @provenance cap
 */
const SCRIPT_FILES_MAX = 8;
/**
 * Bytes of one script file the digest reads; a larger file is hashed by its size and head.
 * @provenance cap
 */
const SCRIPT_FILE_MAX_BYTES = 4_000_000;

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** The hash a skill whose id resolves to nothing carries: installing it later changes the digest. */
export const UNRESOLVED_SKILL_HASH = "unresolved";

export function skillContentHash(content: string | undefined): string {
  return content === undefined ? UNRESOLVED_SKILL_HASH : `sha256:${sha256(content)}`;
}

function insideRoot(file: string, root: string): boolean {
  const relative = path.relative(root, file);
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}

/** Real path of a regular file inside `root` that `word` names, else undefined. */
function projectFile(word: string, root: string): string | undefined {
  try {
    const real = realpathSync(path.resolve(root, word));
    if (!insideRoot(real, realpathSync(root)) || !statSync(real).isFile()) return undefined;
    return real;
  } catch (error) {
    noteSuppressedError("agent-trust-content.projectFile", error, "probe");
    return undefined;
  }
}

/**
 * One hash over the project files the command's words name (the program itself,
 * or the file an interpreter runs: `./run.sh`, `python3 report.py`), or
 * undefined when no word names one. Words the shell would still expand are
 * skipped: their run-time text is unknown.
 */
export function scriptFilesHash(command: string, root: string): string | undefined {
  const files = new Map<string, string>();
  for (const segment of splitShellCommandSegments(command)) {
    for (const word of shellWords(segment)) {
      if ((word.role !== "name" && word.role !== "arg") || word.expands || !word.text) continue;
      const real = projectFile(word.text, root);
      if (!real || files.has(real) || files.size >= SCRIPT_FILES_MAX) continue;
      try {
        const bytes = readFileSync(real);
        const head = bytes.subarray(0, SCRIPT_FILE_MAX_BYTES);
        files.set(real, `${bytes.length}:${sha256(head)}`);
      } catch (error) {
        noteSuppressedError("agent-trust-content.read", error, "probe");
      }
    }
  }
  if (files.size === 0) return undefined;
  const named = [...files].map(([real, hash]) => `${path.relative(root, real)}\n${hash}`).sort();
  return `sha256:${sha256(named.join("\n"))}`;
}
