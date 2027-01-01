/**
 * Claude Code dynamic context lines — `` !`command` `` (and ```` ```! ```` fenced
 * blocks for multi-line commands) in the body of a skill or a command file.
 *
 * Claude runs these commands while loading the skill and splices their output
 * into the text. Mokun never runs third-party skill shell at injection time:
 * that would bypass shell approval and the sandbox, and safety fails closed.
 * Instead the body is rewritten deterministically: every occurrence becomes a
 * numbered `[output of command #N]` marker, and a header asks the model to run
 * the commands first with the shell tool, which goes through normal approval.
 *
 * Commands inside ordinary fenced code blocks are left alone: those are
 * documentation (a skill teaching the syntax), and executing documentation
 * would be the unsafe direction. Inline form requires start-of-line,
 * whitespace, `(` or `[` before the `!` so prose like `Hi!` is untouched.
 */

const INLINE_RE = /(^|[\s([])!`([^`\n]+)`/g;
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})(.*)$/;

export interface DynamicContextRewrite {
  text: string;
  commands: string[];
}

function marker(index: number): string {
  return `[output of command #${index}]`;
}

/** Replace dynamic-context commands with markers; collect them in order. */
export function extractSkillDynamicContext(body: string): DynamicContextRewrite {
  if (!body || !body.includes("!")) return { text: body, commands: [] };
  const commands: string[] = [];
  const out: string[] = [];
  const lines = body.split("\n");
  let fence: { token: string; dynamic: boolean; lines: string[] } | null = null;

  for (const line of lines) {
    if (fence) {
      const close = FENCE_RE.exec(line);
      const closes =
        close !== null &&
        close[1]!.startsWith(fence.token[0]!) &&
        close[1]!.length >= fence.token.length &&
        !close[2]!.trim();
      if (!closes) {
        if (fence.dynamic) fence.lines.push(line);
        else out.push(line);
        continue;
      }
      if (fence.dynamic) {
        const command = fence.lines.join("\n").trim();
        if (command) {
          commands.push(command);
          out.push(marker(commands.length));
        }
      } else {
        out.push(line);
      }
      fence = null;
      continue;
    }
    const open = FENCE_RE.exec(line);
    if (open) {
      const dynamic = open[2]!.trim() === "!";
      fence = { token: open[1]!, dynamic, lines: [] };
      if (!dynamic) out.push(line);
      continue;
    }
    out.push(
      line.replace(INLINE_RE, (_m, lead: string, command: string) => {
        const trimmed = command.trim();
        if (!trimmed) return _m;
        commands.push(trimmed);
        return `${lead}${marker(commands.length)}`;
      })
    );
  }
  // An unterminated fence: keep its text verbatim rather than guess.
  if (fence) {
    if (fence.dynamic) out.push(`${fence.token}!`, ...fence.lines);
  }
  return { text: out.join("\n"), commands };
}

function formatCommand(command: string, index: number): string {
  return command.includes("\n")
    ? `${index}.\n\`\`\`sh\n${command}\n\`\`\``
    : `${index}. \`${command}\``;
}

/**
 * Body with dynamic-context commands turned into an explicit, approval-gated
 * instruction. Unchanged when the body has none.
 */
export function rewriteSkillDynamicContext(
  body: string,
  subject: "skill" | "command" = "skill"
): string {
  const { text, commands } = extractSkillDynamicContext(body);
  if (commands.length === 0) return body;
  const header = [
    `**Dynamic context — run these before following this ${subject}.** The ${subject} expects each command's ` +
      "output where it shows `[output of command #N]`. Mokun does not run them automatically: run each " +
      "with `shell_exec` (normal approval applies) when that tool is offered on this request, and read " +
      `the marker as that output. If no shell tool is offered, tell the user which commands the ${subject} ` +
      "needed and continue without their output.",
    ...commands.map((command, i) => formatCommand(command, i + 1))
  ].join("\n");
  return `${header}\n\n${text}`;
}
