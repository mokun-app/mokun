/** Permissions, hooks, sandbox and memory. */

import type { App, Command } from "../app.js";
import { factsOr } from "../ui/facts.js";
import { hooks } from "./hooks.js";
import { permissions } from "./permissions.js";
import { records, str } from "./values.js";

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
        always: true,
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
  { name: "permissions", description: "Rules and what you always allow", run: permissions },
  { name: "memory", description: "What Mokun remembers here", run: memory },
  {
    name: "hooks",
    description: "Commands that run on their own here",
    run: hooks
  },
  {
    name: "sandbox",
    description: "Shell sandbox",
    run: view("getOsSandboxStatus", "Sandbox", "No sandbox on this system")
  }
];
