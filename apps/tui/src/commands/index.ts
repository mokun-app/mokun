/** One registry behind the palette, the slash menu and help. */

import type { App, Command } from "../app.js";
import { factsOr } from "../ui/facts.js";
import { paint } from "../ui/theme.js";
import { chatCommands } from "./chat.js";
import { extensionCommands } from "./extensions.js";
import { modelCommands } from "./models.js";
import { safetyCommands } from "./safety.js";
import { sessionCommands } from "./sessions.js";
import { openSettings } from "./settings.js";
import { togglePet, toggleSidebar } from "./settings-terminal.js";
import { records, str } from "./values.js";
import { workCommands } from "./work.js";

const KEYS = [
  ["enter", "send; queued while a run works, and enter again sends it now"],
  ["alt+enter / ctrl+j", "new line"],
  ["esc", "stop the run, close a box"],
  ["shift+tab", "change mode"],
  ["ctrl+p", "command palette"],
  ["ctrl+s", "chats"],
  ["ctrl+t", "settings"],
  ["ctrl+o", "open all steps and thoughts; a click opens one"],
  ["ctrl+b", "sidebar"],
  ["ctrl+shift+f", "search the chat"],
  ["ctrl+c twice", "quit"],
  ["@", "add a file of the project"],
  ["ctrl+v", "add the picture or files in the clipboard"],
  ["ctrl+g", "write the message in the editor $EDITOR names"],
  ["!", "run a command yourself"]
];

function help(app: App): void {
  app.read("Help", () => [
    paint.bold("Keys"),
    ...KEYS.map(([key, what]) => `${key!.padEnd(22)}${paint.muted(what!)}`),
    "",
    paint.bold("Commands"),
    ...commands().map((entry) => `/${entry.name.padEnd(21)}${paint.muted(entry.description)}`)
  ]);
}

function settings(app: App): Promise<void> {
  return openSettings(app, (name) => {
    const entry = commands().find((candidate) => candidate.name === name);
    if (entry) runCommand(app, entry);
  });
}

async function projectKnowledge(app: App): Promise<void> {
  const result = await app.call("getProjectKnowledgeStatus", { workspaceRoot: app.folder });
  app.read("Project knowledge", factsOr("Nothing is indexed yet", result));
}

const appCommands: Command[] = [
  { name: "pet", description: "Show or hide the desk pet", run: togglePet },
  { name: "settings", description: "Settings of Mokun and this terminal", run: settings },
  { name: "knowledge", description: "Project knowledge index", run: projectKnowledge },
  {
    name: "sidebar",
    description: "Show or hide the sidebar",
    run: toggleSidebar
  },
  { name: "help", description: "Keys and commands", run: help },
  { name: "quit", description: "Leave", run: () => void process.emit("SIGTERM") }
];

export function commands(): Command[] {
  return [
    ...sessionCommands,
    ...chatCommands,
    ...modelCommands,
    ...workCommands,
    ...extensionCommands,
    ...safetyCommands,
    ...appCommands
  ];
}

/** The runtime's own commands (goal, compact, create…), skills and prompts. */
export async function runtimeCommands(app: App): Promise<Array<Record<string, unknown>>> {
  const own = new Set(commands().map((entry) => entry.name));
  return records(await app.call("listComposerCommands"), "commands").filter((entry) => {
    const surfaces = entry.surfaces;
    const offered = !Array.isArray(surfaces) || !surfaces.length || surfaces.includes("code");
    return offered && !own.has(str(entry.id));
  });
}

export function runCommand(app: App, command: Command, argument = ""): void {
  app.attempt(async () => {
    await command.run(app, argument);
  });
}

export function palette(
  app: App,
  extra: ReadonlyArray<{ name: string; hint: string; run: () => void }>
): void {
  app.list({
    title: "Commands",
    items: [
      ...commands().map((entry) => ({
        label: `/${entry.name}`,
        hint: entry.description,
        run: () => {
          app.closeAll();
          runCommand(app, entry);
        }
      })),
      ...extra.map((entry) => ({
        label: `/${entry.name}`,
        hint: entry.hint,
        run: () => {
          app.closeAll();
          entry.run();
        }
      }))
    ]
  });
}
