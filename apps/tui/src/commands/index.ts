/** One registry behind the palette, the slash menu and help. */

import { API_KEY_FIELDS, customSlotCredentialKey } from "@mokun/runtime/ipc/browser";

import { withoutFlatProviderFields } from "../../../tauri-gui/src/domain/provider-settings-wire.js";

import type { App, Command } from "../app.js";
import { writePreferences } from "../runtime/preferences.js";
import { PET_MIN_ROWS } from "../ui/pet.js";
import { paint } from "../ui/theme.js";
import { chatCommands } from "./chat.js";
import { extensionCommands } from "./extensions.js";
import { modelCommands } from "./models.js";
import { safetyCommands } from "./safety.js";
import { sessionCommands } from "./sessions.js";
import { changeSettings } from "./settings-write.js";
import { isRecord, records, str } from "./values.js";
import { workCommands } from "./work.js";

const KEYS = [
  ["enter", "send (queued while a run works)"],
  ["alt+enter / ctrl+j", "new line"],
  ["esc", "stop the run, close a box"],
  ["shift+tab", "change mode"],
  ["ctrl+p", "command palette"],
  ["ctrl+o", "expand steps and thinking"],
  ["ctrl+b", "sidebar"],
  ["ctrl+shift+f", "search the chat"],
  ["ctrl+c twice", "quit"],
  ["@", "add a file"]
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

/**
 * A settings key that holds a secret, by the runtime's own fields and derived keys
 * (`settings-redaction.ts`): a field, a `field:<id>` entry, or a custom slot's key.
 */
export function holdsSecret(key: string): boolean {
  const [head = "", id = ""] = key.split(":");
  return (
    (API_KEY_FIELDS as readonly string[]).includes(head) || customSlotCredentialKey(id) === key
  );
}

/** The plain values of the settings object; secrets and the flat mirror of a slot left out. */
export function simpleSettings(
  current: Record<string, unknown>
): Array<[string, string | number | boolean]> {
  return Object.entries(withoutFlatProviderFields(current)).filter(
    (entry): entry is [string, string | number | boolean] =>
      ["string", "number", "boolean"].includes(typeof entry[1]) && !holdsSecret(entry[0])
  );
}

async function settings(app: App): Promise<void> {
  const current = await app.call("getSettings");
  const save = (key: string, value: unknown) =>
    app.attempt(
      () => changeSettings(app, (latest) => ({ ...latest, [key]: value })),
      `${key} saved`
    );
  app.list({
    title: "Settings",
    items: simpleSettings(isRecord(current) ? current : {}).map(([key, value]) => ({
      label: key,
      hint: String(value),
      run: () => {
        app.closeAll();
        if (typeof value === "boolean") return save(key, !value);
        app.ask(key, [`Now: ${String(value)}`], (next) => {
          const parsed = typeof value === "number" ? Number(next) : next;
          if (typeof parsed === "number" && !Number.isFinite(parsed)) {
            return app.say("Not a number");
          }
          save(key, parsed);
        });
      }
    }))
  });
}

async function projectKnowledge(app: App): Promise<void> {
  const result = await app.call("getProjectKnowledgeStatus", { workspaceRoot: app.folder });
  app.read("Project knowledge", () => JSON.stringify(result, null, 2).split("\n"));
}

function togglePet(app: App): void {
  if (!app.pictures) {
    return app.say("No pet here: it needs iTerm2, Ghostty, Kitty, WezTerm or Warp, outside tmux");
  }
  app.petWanted = !app.petWanted;
  writePreferences({ pet: app.petWanted });
  if (app.petWanted && app.tui.terminal.rows < PET_MIN_ROWS) {
    return app.say("The pet appears when the window is taller");
  }
  app.say(app.petWanted ? "The pet is here" : "The pet left");
}

const appCommands: Command[] = [
  { name: "pet", description: "Show or hide the desk pet", run: togglePet },
  { name: "settings", description: "All simple settings", run: settings },
  { name: "knowledge", description: "Project knowledge index", run: projectKnowledge },
  {
    name: "sidebar",
    description: "Show or hide the sidebar",
    run: (app) => {
      app.sidebarWanted = !app.sidebarWanted;
      app.refresh();
    }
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
