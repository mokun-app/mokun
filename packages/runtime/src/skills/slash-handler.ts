/**
 * Skill slash command handler — resolves /skill-name triggers to skills.
 *
 * When a user types a slash command that matches a skill's trigger,
 * the handler returns the skill's content for injection into the session.
 */

import { resolveSkillKey } from "./skill-lookup.js";
import type { Skill } from "./types.js";

/** Result of resolving a slash command against available skills. */
export interface SlashCommandResult {
  matched: boolean;
  skill: Skill | null;
  message: string;
  /** Text after the command — the invocation's `$ARGUMENTS` string ("" when none). */
  arguments?: string;
}

/**
 * Resolve a slash command input against available skills.
 * Returns a result indicating whether a skill was matched.
 */
export function resolveSlashCommand(input: string, skills: Skill[]): SlashCommandResult {
  const trimmed = input.trim();

  // Command = first word after `/`: hyphens, dots, `:` for plugin skills (`/plugin:skill`),
  // and `@` for a marketplace-qualified plugin (`/plugin@market:skill`).
  // The payload may span lines (`[\s\S]`) — a multi-line prompt after the command.
  const cmdMatch = trimmed.match(/^\/([\w.:@-]+)(?:\s+([\s\S]+))?$/);
  if (!cmdMatch) {
    return { matched: false, skill: null, message: "" };
  }

  const cmdName = cmdMatch[1]!.toLowerCase();
  const payload = cmdMatch[2];

  // slashCommand, id, legacy id, or a plugin skill's unambiguous bare name.
  const { match: skill, candidates } = resolveSkillKey(skills, cmdName);

  if (!skill && candidates.length > 1) {
    const ids = candidates.map((c) => `/${c.id}`).sort();
    return {
      matched: false,
      skill: null,
      message: `Ambiguous skill: /${cmdName} matches ${ids.join(", ")} — use the full name.`
    };
  }

  if (!skill) {
    return {
      matched: false,
      skill: null,
      message: `Unknown skill: /${cmdName}. Available skills: ${skills.map((s) => `/${s.slashCommand || s.id}`).join(", ")}`
    };
  }

  if (payload) {
    return {
      matched: true,
      skill,
      message: `Activating skill "${skill.name}" with context: ${payload}`,
      arguments: payload.trim()
    };
  }

  return {
    matched: true,
    skill,
    message: `Activating skill "${skill.name}": ${skill.description}`,
    arguments: ""
  };
}

/** List all available skills formatted for display. */
export function listSkills(skills: Skill[]): string {
  if (skills.length === 0) {
    return "No skills installed. Drop SKILL.md files into .mokun/skills/ (project), ~/.claude/skills/, ~/.cursor/skills/, ~/.agents/, or ~/.config/mokun/skills/ (global). You can also import a Claude .skill package from the Skills panel.";
  }

  const lines = skills.map((s) => {
    const trigger = s.slashCommand || `/${s.id}`;
    return `  ${trigger} — ${s.name}: ${s.description}`;
  });

  return `Installed skills (${skills.length}):\n${lines.join("\n")}`;
}
