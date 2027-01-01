# Skills

The **Skills & Plugins** row in the sidebar (every chat) and a project's home → Settings → **Skills** (that project only). Skills are `SKILL.md` packages that bring instructions, references and scripts the agent loads from the skill catalog when a task matches, or that you run as a `/` command.

Mokun discovers skills in:

- `.mokun/skills/`, `skills/`, `.agents/skills/`, `.claude/skills/`, `.cursor/skills/` in your workspace — project-level
- `~/.config/mokun/skills/`, `~/.agents/`, `~/.claude/skills/`, `~/.cursor/skills/` — user-level
- Installed Claude Code plugins

The Skills pane shows all discovered skills with their name and description (no per-skill switch: every skill is available), installs skills from a GitHub URL, a `.skill` / `.zip` file or a folder, browses the registry, and manages Claude Code plugins. The composer's **+ → Skills** invokes a skill for the next message, like typing `/skill-name`.

**Plugins** lists the installed Claude Code plugins and, under **Discover**, those of your marketplaces: Anthropic's official and community lists, the ones Claude Code already knows and the ones you add with **Add marketplace…** (a GitHub address). The lists come from GitHub when you open the page; the plugins are made by third parties and Mokun has not checked them. Search them, or paste the GitHub address of a plugin; an address with several plugins shows them to choose from. **View** shows what a plugin brings (skills, commands, sub-agents, MCP servers, hooks) before anything is installed. Its hooks stay off unless you switch on **Allow hooks**, its MCP servers start only after you trust them. When a newer version exists, the plugin shows an update button that first lists what changes; nothing updates on its own. **Uninstall** is in the plugin's … menu.
