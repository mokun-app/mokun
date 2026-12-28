/** Permission rules, hooks, sandbox and memory. */

import {
  PERMISSION_RULE_DECISIONS,
  readPermissionRules
} from "../../../tauri-gui/src/domain/permission-rules.js";

import type { App, Command } from "../app.js";
import { forDisplay, original } from "../runtime/sanitize.js";
import { factsOr } from "../ui/facts.js";
import { records, str } from "./values.js";

async function permissions(app: App): Promise<void> {
  // Read from what the runtime sent: a rule is removed by its exact text.
  const view = forDisplay(readPermissionRules(original(await app.call("getPermissionRules"))));
  const layers = view.editableLayers;
  const add = (decision: string, layer: string) =>
    app.ask(`New ${decision} rule (${layer})`, ["For example: Bash(npm test:*)"], (rule) =>
      app.attempt(async () => {
        await app.call("addPermissionRule", { layer, decision, rule });
        await permissions(app);
      })
    );
  app.list({
    title: "Permission rules",
    empty: "No rules · ctrl+n to add",
    lead: view.errors,
    items: view.rules.map((rule) => ({
      label: `${rule.decision.padEnd(5)} ${rule.raw}`,
      hint: rule.source
    })),
    keys: [
      {
        key: "ctrl+n",
        label: "add",
        run: () => chooseRule()
      },
      {
        key: "ctrl+d",
        label: "remove",
        run: (_item, index) => {
          const rule = original(view.rules[index]);
          app.closeAll();
          if (!rule) return;
          app.attempt(async () => {
            await app.call("removePermissionRule", {
              layer: rule.source,
              decision: rule.decision,
              rule: rule.raw
            });
            await permissions(app);
          });
        }
      }
    ]
  });
  function chooseRule(): void {
    app.list({
      title: "Add rule",
      items: layers.flatMap((layer) =>
        PERMISSION_RULE_DECISIONS.filter(
          (decision) => decision !== "allow" || layer.allowHonored
        ).map((decision) => ({
          label: `${decision} · ${layer.source}`,
          run: () => {
            app.closeAll();
            add(decision, layer.source);
          }
        }))
      )
    });
  }
}

async function memory(app: App): Promise<void> {
  const all = records(await app.call("listMemories", { workspaceRoot: app.folder }), "memories");
  app.list({
    title: "Memory",
    empty: "Nothing remembered · ctrl+n to add",
    items: all.map((entry) => ({
      label: str(entry.topic),
      hint: str(entry.category),
      detail: str(entry.content)
    })),
    keys: [
      {
        key: "ctrl+n",
        label: "add",
        run: () =>
          app.ask("Topic", [], (topic) =>
            app.ask("What to remember", [topic], (content) =>
              app.attempt(
                () =>
                  app.call("createMemory", {
                    workspaceRoot: app.folder,
                    category: "project",
                    topic,
                    content
                  }),
                "Remembered"
              )
            )
          )
      },
      {
        key: "ctrl+d",
        label: "delete",
        run: (_item, index) => {
          const entry = all[index];
          app.closeAll();
          if (!entry) return;
          app.confirm("Delete memory", [str(entry.topic)], () =>
            app.attempt(
              () => app.call("deleteMemory", { id: entry.id, workspaceRoot: app.folder }),
              "Deleted"
            )
          );
        }
      }
    ]
  });
}

function view(method: string, title: string, empty: string) {
  return async (app: App) => {
    const result = await app.call(method);
    app.read(title, factsOr(empty, result));
  };
}

export const safetyCommands: Command[] = [
  { name: "permissions", description: "Allow, ask and deny rules", run: permissions },
  { name: "memory", description: "What Mokun remembers here", run: memory },
  {
    name: "hooks",
    description: "Project hooks",
    run: view("getProjectHooks", "Hooks", "This project has no hooks")
  },
  {
    name: "sandbox",
    description: "Shell sandbox",
    run: view("getOsSandboxStatus", "Sandbox", "No sandbox on this system")
  }
];
