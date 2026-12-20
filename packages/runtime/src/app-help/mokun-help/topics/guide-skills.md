# Skills

The **Skills** row in the sidebar (every chat) and a project's home → Settings → **Skills** (that project only). Skills are `SKILL.md` packages that bring instructions, references and scripts the agent loads from the skill catalog when a task matches, or that you run as a `/` command.

Mokun discovers skills in:

- `.mokun/skills/`, `skills/`, `.agents/skills/`, `.claude/skills/`, `.cursor/skills/` in your workspace — project-level
- `~/.config/mokun/skills/`, `~/.agents/`, `~/.claude/skills/`, `~/.cursor/skills/` — user-level
- Installed Claude Code plugins

The Skills pane shows all discovered skills with their name and description (no per-skill switch: every skill is available), installs skills from a GitHub URL, a `.skill` / `.zip` file or a folder, browses the registry, and manages Claude Code plugins. The composer's **+ → Skills** invokes a skill for the next message, like typing `/skill-name`.
