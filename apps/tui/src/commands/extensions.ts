/** Skills, MCP servers and plugins. */

import type { App, Command } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { facts, factsOr } from "../ui/facts.js";
import { records, str } from "./values.js";

/** Room for facts inside a box; the box wraps again when it is narrower. @provenance design */
const DETAIL_WIDTH = 72;

async function skills(app: App): Promise<void> {
  const all = records(await app.call("listSkills"), "skills");
  const enabled = (skill: Record<string, unknown>) =>
    skill.projectEnabled !== false && skill.enabled !== false;
  app.list({
    title: "Skills",
    empty: "No skills installed",
    items: all.map((skill) => ({
      label: str(skill.name, str(skill.id)),
      hint: enabled(skill) ? str(skill.scope) : "off",
      detail: str(skill.description),
      run: () =>
        app.attempt(async () => {
          const result = await app.call("getSkill", { id: original(skill).id });
          app.read(str(skill.name), factsOr("Nothing more is known", result));
        })
    })),
    keys: [
      {
        key: "ctrl+t",
        label: "on/off here",
        run: (_item, index) => {
          const skill = all[index];
          app.closeAll();
          if (!skill) return;
          app.attempt(async () => {
            await app.call("setSkillEnabled", {
              id: original(skill).id,
              enabled: !enabled(skill),
              workspaceRoot: app.folder,
              scope: "project"
            });
            await skills(app);
          });
        }
      },
      {
        key: "ctrl+n",
        label: "add from folder",
        always: true,
        run: () =>
          app.ask("Install skill", ["Folder or archive to install."], (path) =>
            app.attempt(() => app.call("installSkill", { path }), "Installed")
          )
      }
    ]
  });
}

async function mcp(app: App): Promise<void> {
  const all = records(await app.call("listMcpServers"), "servers");
  const act = (
    key: string,
    label: string,
    run: (server: Record<string, unknown>) => Promise<unknown>
  ) => ({
    key,
    label,
    run: (_item: unknown, index: number) => {
      const server = all[index];
      app.closeAll();
      if (!server) return;
      app.attempt(async () => {
        await run(original(server));
        await mcp(app);
      });
    }
  });
  app.list({
    title: "MCP servers",
    empty: "No servers · ctrl+n to add",
    items: all.map((server) => ({
      label: str(server.name),
      hint: [
        server.enabled === false ? "off" : server.connected ? "connected" : "not connected",
        str(server.scope),
        server.needsSignIn ? "needs sign-in" : ""
      ]
        .filter(Boolean)
        .join(" · "),
      detail: [str(server.command), str(server.url), `${records(server.tools).length} tools`]
        .filter(Boolean)
        .join("\n")
    })),
    keys: [
      act("ctrl+t", "on/off", (server) =>
        app.call("toggleMcpServer", { name: server.name, enabled: server.enabled === false })
      ),
      act("ctrl+r", "reconnect", (server) => app.call("reconnectMcpServer", { name: server.name })),
      act("ctrl+d", "remove", (server) => app.call("removeMcpServer", { name: server.name })),
      {
        key: "ctrl+n",
        label: "add",
        always: true,
        run: () =>
          app.ask(
            "Add MCP server",
            ['Paste the server JSON, e.g. {"mcpServers":{"name":{"command":"…"}}}'],
            (json) => app.attempt(() => app.call("addMcpServer", { json }), "Added")
          )
      }
    ]
  });
}

async function pendingMcp(app: App): Promise<void> {
  const pending = records(await app.call("getPendingMcpProjectServers"), "pending");
  app.list({
    title: "Servers this project wants to start",
    empty: "None waiting",
    items: pending.map((server) => ({
      label: str(server.name),
      detail: facts(server, DETAIL_WIDTH).join("\n"),
      run: () => {
        app.closeAll();
        app.confirm("Trust server", [`Start “${str(server.name)}” from this project?`], () =>
          app.attempt(
            () =>
              app.call("trustMcpProjectServer", {
                name: original(server).name,
                launchDigest: original(server).launchDigest
              }),
            "Trusted"
          )
        );
      }
    }))
  });
}

async function plugins(app: App): Promise<void> {
  const all = records(await app.call("listMokunPlugins"), "plugins");
  app.list({
    title: "Plugins",
    empty: "No plugins · ctrl+n to add",
    items: all.map((plugin) => ({ label: str(plugin.name), detail: str(plugin.description) })),
    keys: [
      {
        key: "ctrl+n",
        label: "add",
        always: true,
        run: () =>
          app.ask("Plugin address", [], (url) =>
            app.attempt(async () => {
              const preview = (await app.call("previewClaudePlugin", { url })) as {
                digest?: unknown;
              };
              app.confirm("Install plugin", facts(preview, DETAIL_WIDTH).slice(0, 12), () =>
                app.attempt(
                  () =>
                    app.call("installClaudePlugin", {
                      url,
                      expectedDigest: original(preview).digest
                    }),
                  "Installed"
                )
              );
            })
          )
      },
      {
        key: "ctrl+d",
        label: "remove",
        run: (_item, index) => {
          const plugin = all[index];
          app.closeAll();
          if (plugin) {
            app.attempt(
              () => app.call("uninstallMokunPlugin", { name: original(plugin).name }),
              "Removed"
            );
          }
        }
      }
    ]
  });
}

export const extensionCommands: Command[] = [
  { name: "skills", description: "Installed skills", run: skills },
  { name: "mcp", description: "MCP servers", run: mcp },
  { name: "mcp-trust", description: "Approve this project's MCP servers", run: pendingMcp },
  { name: "plugins", description: "Plugins", run: plugins }
];
