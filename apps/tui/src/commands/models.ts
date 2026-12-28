/** Model, thinking level and providers. Keys go to the runtime and are not kept here. */

import { withSettingValue } from "../../../tauri-gui/src/features/providers/provider-settings-model.js";
import { readModelThinking } from "../../../tauri-gui/src/domain/model-thinking.js";

import {
  readLocalServers,
  type LocalServer
} from "../../../tauri-gui/src/features/providers/local-servers.js";

import type { App, Command } from "../app.js";
import { original } from "../runtime/sanitize.js";
import { factsOr } from "../ui/facts.js";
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

/** A key alone answers nothing: it is tried, and the models it opens are offered. */
async function useNewKey(app: App, provider: string): Promise<void> {
  app.say("Trying the key…", null);
  await app.call("testConnection", { provider });
  app.say("The key works. Pick a model.");
  app.closeAll();
  await models(app);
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
              secret ? ["Kept sealed on this computer, for the app and every project."] : [],
              (value) =>
                app.attempt(async () => {
                  const setting = str(original(field).setting);
                  await save(
                    app,
                    (current) => withCredential(current, setting, value),
                    `${name} set`
                  );
                  if (secret) await useNewKey(app, id);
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
            app.read("Connection", factsOr("The provider answered", result));
          })
      }
    ]
  });
}

/** The model servers on this computer; choosing one makes it the provider. */
async function localServers(app: App, providers: Record<string, unknown>[]): Promise<void> {
  const servers = readLocalServers(await app.call("discoverLocalServers"));
  const use = async (server: LocalServer) => {
    const own = server.configuredProviderId ?? server.kind;
    const known = providers.some((entry) => original(entry).id === own);
    await changeSettings(app, (current) =>
      known
        ? { ...current, provider: own }
        : {
            ...withCredential(current, "customProviderBaseUrl", server.baseUrl),
            provider: "custom"
          }
    );
    app.closeAll();
    app.say(`Provider: ${server.name}`);
    await models(app);
  };
  app.list({
    title: "Local servers",
    empty: "No local server answered",
    enter: "use",
    items: servers.map((server) => ({
      label: server.name,
      hint: server.status === "not-running" ? "not running" : `${server.models.length} models`,
      detail: server.baseUrl,
      run: () => app.attempt(() => use(original(server)))
    }))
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
        run: () => app.attempt(() => localServers(app, list))
      }
    ]
  });
}

async function local(app: App): Promise<void> {
  const library = await app.call("getLocalLibrary");
  app.read("Local engine", factsOr("No local models yet", library));
}

export const modelCommands: Command[] = [
  { name: "model", description: "Pick the model", run: models },
  { name: "effort", description: "Thinking level", run: effort },
  { name: "connect", description: "Providers and keys", run: connect },
  { name: "local", description: "Mokun's own local engine", run: local }
];
