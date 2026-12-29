/** Model-facing messages of the harness-owned path boundary (`path-boundary-policy.ts`). */

import { getToolEffects } from "../../tools/tool-effects.js";
import type { PolicyRefusal } from "./steering-render.js";

/**
 * The teaching message for a harness-owned path.
 *
 * Follows the house style for harness control: say what was refused, WHY, and
 * what the actual fix is — including where to look it up, because "exclude a
 * directory from a build tool" is a per-tool detail the harness should not
 * guess at. See `docs/Harness-Intentional-Exceptions.md`. `dir` is the
 * path's first segment (the harness-owned directory it lands in).
 */
export function buildHarnessOwnedPathRefusal(
  path: string,
  dir: string,
  toolName: string
): PolicyRefusal {
  // The writable zones lead: this message only fires outside them, and a path
  // at the wrong depth (`.mokun/preview.html`) belongs in one of them.
  const writableHere =
    dir === ".mokun"
      ? "Write there instead: `.mokun/tmp/<a folder of your own>/` for verification scratch (other chats share `.mokun/tmp/`), or `.mokun/mockups/<name>/` for a durable design mockup (e.g. `.mokun/mockups/<name>/index.html`). A slash command of this project is `.mokun/commands/<name>.md`. "
      : "";
  const code = "harness_owned_path";
  const head = `\`${toolName}\` may not write, edit, move or delete inside \`${dir}/\` (\`${path}\`). `;
  if (getToolEffects(toolName)?.checkpointMode === "relocate") {
    return {
      code,
      body:
        head +
        `\`${dir}/\` belongs to Mokun, so project file tools leave it alone. ` +
        `A file you made there yourself (a shell heredoc, a script's output) is yours to remove: ` +
        `\`shell_exec\` with \`rm\` does it. Anything else in it is Mokun's — leave it. ` +
        `Scratch goes to a folder of your own below \`.mokun/tmp/\`.`
    };
  }
  return {
    code,
    body:
      head +
      writableHere +
      `The rest of \`${dir}/\` is Mokun's: generated, rewritten automatically, and anything ` +
      `changed there is lost on the next run. Reading inside \`${dir}/\` stays allowed. ` +
      `If a project tool trips over \`${dir}/\`, it is SCANNING it (a Tailwind \`content\` glob, ` +
      `a TypeScript \`include\`, a linter, a bundler): add \`${dir}/\` to that tool's ignore list, ` +
      `looking the key up (Context7 via \`enable_mcp_server\`, or the tool's docs) instead of guessing.`
  };
}

/**
 * Allowed-with-caveats guidance for the sanctioned scratch area.
 * Rendered as guidance, not a refusal: the write proceeds, and the caveat tells
 * the model that the area is shared. Mokun clears a session's own folder when
 * the chat closes (`session-scratch.ts`); a model's cleanup is the only thing
 * that could delete another chat's files there.
 */
export function buildHarnessScratchGuidance(path: string, toolName: string): PolicyRefusal {
  const head =
    `\`${toolName}\` wrote \`${path}\` inside Mokun's scratch area ` +
    "(`.mokun/tmp/`): temporary, NOT project source — do not import from it or scan it with project tooling.";
  // A file already in a folder below `.mokun/tmp/` follows the layout the
  // session context names; only a file at the top level needs the shared-area rule.
  const segments = path.replace(/\\/g, "/").split("/").filter(Boolean);
  const root = segments.findIndex((segment) => segment.toLowerCase() === ".mokun");
  // `.mokun` / `tmp` / <folder> / <file>
  const inOwnFolder = root >= 0 && segments.length - root > 3;
  return {
    code: "scratch_write",
    body: inOwnFolder
      ? `${head} Mokun clears this chat's folder when the chat closes.`
      : `${head} Other chats in this folder and Mokun's own checks use it too, so keep your files in ` +
        "this chat's own folder below it (named in the session context): Mokun clears that folder when " +
        "the chat closes. Never delete `.mokun/tmp/` itself or another chat's folder."
  };
}
