/** Model, thinking level and providers. Keys go to the runtime and are not kept here. */

import { withSettingValue } from "../../../tauri-gui/src/features/providers/provider-settings-model.js";
import { readModelThinking } from "../../../tauri-gui/src/domain/model-thinking.js";

import type { App, Command } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { changeSettings } from "./settings-write.js";
import { records, str } from "./values.js";

async function models(app: App): Promise<void> {
  const choices = app.view().stream.modelChoices;
  const current = app.view().models.activeModel;
  // A runtime without `modelChoices` lists bare ids.
  const entries = choices?.length
    ? choices
    : app.view().models.availableModels.map((model) => ({
        model,
        provider: "",
        providerLabel: "",
        paused: undefined
      }));
  app.list({
    title: "Model",
    empty: "No models · /connect",
    items: entries.map((entry) => ({
      label: entry.model,
      hint: [
        entry.providerLabel,
        entry.model === current ? "in use" : "",
        entry.paused ? "paused" : ""
      ]
        .filter(Boolean)
        .join(" · "),
      run: () => {
        if (entry.paused) return app.say("That provider needs its key or sign-in · /connect");
        app.closeAll();
        const { model, provider } = original(entry);
        app.attempt(
          () => app.call("setModel", { model, ...(provider ? { provider } : {}) }),
          `Model: ${entry.model}`
        );
      }
    }))
  });
}

/** `--model`: a model id, or `provider/model` where two providers serve the same one. */
export async function switchModel(app: App, wanted: string): Promise<void> {
  const choices = original(app.view().stream.modelChoices) ?? [];
  const match =
    choices.find((entry) => `${entry.provider}/${entry.model}` === wanted) ??
    choices.find((entry) => entry.model === wanted);
  if (!match && !original(app.view().models.availableModels).includes(wanted)) {
    throw new Error(`There is no model ${wanted} · /model lists them`);
  }
  const { model, provider } = match ?? { model: wanted, provider: "" };
  await app.call("setModel", { model, ...(provider ? { provider } : {}) });
}

async function effort(app: App): Promise<void> {
  const { activeModel, activeProvider } = original(app.view().models);
  const result = await app.call("getThinkingVariants", {
    ...(activeModel ? { modelId: activeModel } : {}),
    ...(activeProvider ? { provider: activeProvider } : {})
  });
  const inUse = app.view().models.chatThinkingEffective;
  app.list({
    title: "Thinking",
    empty: "This model has no thinking levels",
    items: (readModelThinking(result)?.levels ?? []).map((level) => ({
      label: level.label,
      hint: level.id === inUse ? "in use" : "",
      run: () => {
        app.closeAll();
        app.attempt(
          () => app.call("setChatThinkingMode", { mode: original(level).id }),
          `Thinking: ${level.label}`
        );
      }
    }))
  });
}

/** One credential field, as the runtime's provider list names it, set in the whole settings. */
export function withCredential(
  settings: Record<string, unknown>,
  setting: string,
  value: string
): Record<string, unknown> {
  const custom = /^customProvider(BaseUrl|ApiKey)$/.exec(setting);
  if (!custom) return withSettingValue(settings, setting, value);
  const slots = records(settings, "customProviders");
  const previous = slots.find((slot) => slot.id === "default") ?? { id: "default" };
  const field = custom[1] === "BaseUrl" ? "baseUrl" : "apiKey";
  return {
    ...settings,
    customProviders: [
      ...slots.filter((slot) => slot.id !== "default"),
      { ...previous, [field]: value }
    ]
  };
}

async function save(
  app: App,
  change: (current: Record<string, unknown>) => Record<string, unknown>,
  done: string
): Promise<void> {
  await changeSettings(app, change);
  app.say(done);
}

async function provider(app: App, entry: Record<string, unknown>): Promise<void> {
  const id = str(original(entry).id);
  const fields = records(entry.credentialFields);
  app.list({
    title: str(entry.name, id),
    lead: [str(entry.description), str(entry.docsUrl)].filter(Boolean),
    items: [
      {
        label: "Use this provider",
        run: () => {
          app.closeAll();
          app.attempt(async () => {
            await save(
              app,
              (current) => ({ ...current, provider: id }),
              `Provider: ${str(entry.name, id)}`
            );
            await models(app);
          });
        }
      },
      ...fields.map((field) => {
        const secret = field.secret === true;
        const name = str(field.kind) === "baseUrl" ? "Address" : "API key";
        return {
          label: `Set ${name}`,
          hint: str(field.placeholder),
          run: () =>
            app.ask(
              `${str(entry.name, id)} · ${name}`,
              secret
                ? ["Held by the running runtime only; the desktop app manages stored keys."]
                : [],
              (value) =>
                app.attempt(async () => {
                  const setting = str(original(field).setting);
                  await save(
                    app,
                    (current) => withCredential(current, setting, value),
                    `${name} set`
                  );
                }),
              { secret }
            )
        };
      }),
      {
        label: "Test connection",
        run: () =>
          app.attempt(async () => {
            const result = await app.call("testConnection", { provider: id });
            app.read("Connection", () => JSON.stringify(result, null, 2).split("\n"));
          })
      }
    ]
  });
}

async function connect(app: App): Promise<void> {
  const list = records(await app.call("listProviders"), "providers");
  app.list({
    title: "Providers",
    items: list.map((entry) => ({
      label: str(entry.name, str(entry.id)),
      hint: entry.isActive ? "in use" : entry.isLocal ? "local" : "",
      detail: str(entry.description),
      run: () => app.attempt(() => provider(app, entry))
    })),
    keys: [
      {
        key: "ctrl+l",
        label: "find local servers",
        run: () =>
          app.attempt(async () => {
            const found = records(await app.call("discoverLocalServers"), "servers");
            app.read("Local servers", () =>
              found.length
                ? found.map((server) => JSON.stringify(server))
                : ["No local server answered"]
            );
          })
      }
    ]
  });
}

async function local(app: App): Promise<void> {
  const library = await app.call("getLocalLibrary");
  app.read("Local engine", () => JSON.stringify(library, null, 2).split("\n"));
}

export const modelCommands: Command[] = [
  { name: "model", description: "Pick the model", run: models },
  { name: "effort", description: "Thinking level", run: effort },
  { name: "connect", description: "Providers and keys", run: connect },
  { name: "local", description: "Mokun's own local engine", run: local }
];
