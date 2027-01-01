/** Claude Code plugins: the installed ones, and adding one from a GitHub address. */

import {
  choiceRows,
  dotted,
  PLUGIN_KINDS,
  pluginObstacle,
  readInstalledPlugins,
  readPluginAnswer,
  replacedVersion,
  shortNameList,
  warningSubjects,
  type PluginKind,
  type PluginPreview,
  type PluginRequest
} from "../../../tauri-gui/src/domain/claude-plugins.js";
import type { App } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { records, str } from "./values.js";

const KIND: Record<PluginKind, string> = {
  skill: "Skills",
  command: "Commands",
  agent: "Sub-agents",
  mcp: "MCP servers",
  hook: "Hooks"
};

/** What the plugin brings and runs, before anything is written. */
function about(preview: PluginPreview): string[] {
  const parts = PLUGIN_KINDS.filter((kind) => kind !== "hook").flatMap((kind) => {
    const names = preview.parts.filter((part) => part.kind === kind).map(({ name }) => name);
    return names.length > 0 ? [`${KIND[kind]}: ${shortNameList(names)}`] : [];
  });
  const files = warningSubjects(preview, "dangerous_pattern");
  return [
    dotted(preview.version, `${preview.source.place} @ ${preview.source.commit}`),
    ...(preview.description ? [preview.description] : []),
    ...parts,
    ...preview.hooks.map((hook) => `Hook ${hook.event}: ${hook.command}`),
    ...(files.length > 0 ? [`Commands worth a look in: ${shortNameList(files)}`] : [])
  ];
}

function confirmInstall(app: App, request: PluginRequest, preview: PluginPreview): void {
  const obstacle = pluginObstacle(preview);
  const isCurrent = preview.existing?.unchanged === true;
  const verb = replacedVersion(preview) ? "Update" : "Install";
  const install = (allowHooks: boolean) => () => {
    app.closeAll();
    app.attempt(
      () =>
        app.call("installClaudePlugin", {
          ...request,
          expectedDigest: preview.digest,
          allowHooks
        }),
      replacedVersion(preview) ? "Updated" : "Installed"
    );
  };
  const hasHooks = preview.hooks.length > 0;
  const ways = [
    { label: hasHooks ? `${verb}, hooks stay off` : verb, run: install(false) },
    ...(hasHooks
      ? [{ label: `${verb} and allow its hooks in every project`, run: install(true) }]
      : [])
  ];
  app.list({
    title: preview.name,
    lead: [
      ...about(preview),
      ...(obstacle ? [obstacle] : []),
      ...(isCurrent ? ["Already installed"] : [])
    ],
    filter: false,
    items: [{ label: "Cancel", run: () => app.closeAll() }, ...(obstacle || isCurrent ? [] : ways)]
  });
}

async function look(app: App, request: PluginRequest): Promise<void> {
  const raw = await app.call("previewClaudePlugin", request);
  const shown = readPluginAnswer(raw);
  const source = readPluginAnswer(original(raw));
  if (!shown || !source) throw new Error("No plugin there");
  if ("preview" in shown) {
    confirmInstall(app, request, shown.preview);
    return;
  }
  if (!("choice" in source)) return;
  const rows = choiceRows(source.choice);
  app.list({
    title: `${shown.choice.plugins.length} plugins at ${shown.choice.repo}`,
    empty: "No plugins there",
    items: shown.choice.plugins.map((offer, index) => ({
      label: offer.displayName ?? offer.name,
      detail: offer.description ?? "",
      run: () => {
        const next = rows[index]?.request;
        if (next) app.attempt(() => look(app, next));
      }
    }))
  });
}

export async function plugins(app: App): Promise<void> {
  const answer = await app.call("listMokunPlugins");
  const all = records(answer, "plugins");
  const { claudeCode } = readInstalledPlugins(answer);
  const act = (method: string, params: Record<string, unknown>) => {
    app.closeAll();
    app.attempt(async () => {
      await app.call(method, params);
      await plugins(app);
    });
  };
  app.list({
    title: "Plugins",
    empty: "No plugins · ctrl+n to add",
    items: [
      ...all.map((plugin) => ({
        label: str(plugin.name),
        hint: dotted(
          str(plugin.version),
          plugin.hasHooks === true ? `hooks ${plugin.hooksAllowed === true ? "on" : "off"}` : ""
        ),
        detail: str(plugin.description)
      })),
      ...claudeCode.map(({ name, version }) => ({
        label: name,
        hint: dotted(version, "installed in Claude Code")
      }))
    ],
    keys: [
      {
        key: "ctrl+n",
        label: "add",
        always: true,
        run: () =>
          app.ask("Plugin address", ["owner/repository or a link to it on GitHub"], (url) =>
            app.attempt(() => look(app, { url: url.trim() }))
          )
      },
      {
        key: "ctrl+t",
        label: "hooks on/off",
        run: (_item, index) => {
          const plugin = all[index];
          if (plugin?.hasHooks !== true) return;
          const allowed = plugin.hooksAllowed !== true;
          act("setMokunPluginHooks", { name: original(plugin).name, allowed });
        }
      },
      {
        key: "ctrl+d",
        label: "remove",
        run: (_item, index) => {
          const plugin = all[index];
          if (plugin) act("uninstallMokunPlugin", { name: original(plugin).name });
        }
      }
    ]
  });
}
