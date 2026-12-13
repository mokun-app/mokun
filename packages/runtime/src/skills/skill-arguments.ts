/**
 * Skill invocation arguments — Claude Code `$ARGUMENTS` semantics.
 *
 * A user runs `/deploy api "staging eu"`; the text after the command is the
 * invocation's argument string. In the SKILL.md body:
 *
 * - `$ARGUMENTS`     → the full argument string, verbatim.
 * - `$ARGUMENTS[N]`  → the N-th shell-style argument, **0-based**.
 * - `$N`             → shorthand for `$ARGUMENTS[N]` (`$0` is the first).
 *
 * Indexing follows Claude Code's current skill docs (0-based), not the older
 * `commands/*.md` docs where `$1` was the first argument.
 *
 * KV discipline: skill bodies live in the system-prompt prefix, so the body is
 * never rewritten per invocation (placeholders stay literal). The values are
 * delivered as a compact binding inside the invocation's own append-only
 * command-context message (`formatSkillArgumentBinding`).
 *
 * Divergences, both deliberate:
 * - `$N` shorthand counts only when the skill opts into arguments
 *   (`argument-hint`, or `$ARGUMENTS` in the body). Otherwise an argument-free
 *   skill's `awk '{print $1}'` is not an argument placeholder.
 * - A body with no placeholders gets no binding (Claude appends
 *   `ARGUMENTS: …`); in Mokun the user's prose after the command is already
 *   the turn's task.
 */

/** Shell-style split: whitespace separates; '…' and "…" group; backslash escapes. */
export function splitSkillArguments(raw: string): string[] {
  const out: string[] = [];
  let current = "";
  let started = false;
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]!;
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === "\\" && quote === '"' && i + 1 < raw.length) current += raw[++i]!;
      else current += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      started = true;
    } else if (ch === "\\" && i + 1 < raw.length) {
      current += raw[++i]!;
      started = true;
    } else if (/\s/u.test(ch)) {
      if (started) out.push(current);
      current = "";
      started = false;
    } else {
      current += ch;
      started = true;
    }
  }
  if (started) out.push(current);
  return out;
}

/** True when the body names any argument placeholder this module expands. */
export function skillBodyUsesArgumentPlaceholders(
  body: string,
  options: { argumentHint?: string | undefined } = {}
): boolean {
  if (!body) return false;
  if (body.includes("$ARGUMENTS")) return true;
  return Boolean(options.argumentHint?.trim()) && /\$\d/.test(body);
}

/**
 * Leads a binding so the run entry commits it to history (user evidence that
 * must survive follow-up submits) instead of the per-submit tail.
 */
export const SKILL_ARGUMENTS_SENTINEL = "[SKILL ARGUMENTS]";

/**
 * Deterministic binding of one user invocation's arguments, or undefined when
 * the body has no argument placeholders. Missing positions are empty.
 */
export function formatSkillArgumentBinding(
  skillId: string,
  body: string,
  rawArguments: string,
  options: { argumentHint?: string | undefined } = {}
): string | undefined {
  if (!skillBodyUsesArgumentPlaceholders(body, options)) return undefined;
  const full = rawArguments.trim();
  const values = [`$ARGUMENTS = «${full}»`];
  splitSkillArguments(full).forEach((value, index) => values.push(`$${index} = «${value}»`));
  return (
    `${SKILL_ARGUMENTS_SENTINEL}\n` +
    `Skill ${skillId} invoked with arguments: ${values.join("; ")} — ` +
    "read the skill's placeholders with these values ($N = $ARGUMENTS[N], 0-based; any other position is empty)."
  );
}
