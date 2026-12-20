# Skills & rules

| Mechanism               | Location                                                                                                                                                                                                                                                         |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AGENTS.md**           | Repo root + `AGENTS.override.md` and Claude/Gemini/Cursor/Copilot/Windsurf/Cline aliases; global `~/.mokun/AGENTS.md`; nested files on first touch                                                                                                               |
| **SKILL.md**            | Project `.mokun/skills/`, `skills/`, `.agents/skills/`, `.claude/skills/`, `.cursor/skills/`; home `~/.config/mokun/skills/`, `~/.agents/`, `~/.claude/skills/`, `~/.cursor/skills/`; Claude Code plugins; install from a GitHub URL or a `.skill` / `.zip` file |
| **Built-in help**       | `mokun-help`: Mokun's own manual (this catalog and the GUI Guide) as a read-only skill, loaded for questions about the app itself; it links Settings pages as `mokun://settings/<page>`                                                                          |
| **Project conventions** | Optional leftover `.mokun/conventions.md` (not auto-created; AGENTS.md is the owner)                                                                                                                                                                             |

See Guardrails, Skill System.
