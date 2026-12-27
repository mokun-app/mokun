/** Model, thinking level and providers. Keys go to the runtime and are not kept here. */

import type { App, Command } from "../app.js";
import { isRecord, records, str } from "./values.js";

async function models(app: App): Promise<void> {
  const choices = app.view().stream.modelChoices;
  const current = app.view().models.activeModel;
  const entries = choices?.length
    ? (choices as unknown as Record<string, unknown>[])
    : app.view().models.availableModels.map((model): Record<string, unknown> => ({ model }));
  app.list({
    title: "Model",
    empty: "No models · /connect",
    items: entries.map((entry) => {
      const model = str(entry.model, str(entry.id));
      const provider = str(entry.provider, str(entry.providerId));
      return {
        label: model,
        hint: [str(entry.providerLabel, provider), model === current ? "in use" : ""]
          .filter(Boolean)
          .join(" · "),
        run: () => {
          app.closeAll();
          app.attempt(
            () => app.call("setModel", { model, ...(provider ? { provider } : {}) }),
            `Model: ${model}`
          );
        }
      };
    })
  });
}

async function effort(app: App): Promise<void> {
  const { activeModel, activeProvider } = app.view().models;
  const result = await app.call("getThinkingVariants", {
    ...(activeModel ? { modelId: activeModel } : {}),
    ...(activeProvider ? { provider: activeProvider } : {})
  });
  const variants = isRecord(result)
    ? (Object.values(result).find(Array.isArray) as unknown[] | undefined)
    : (result as unknown[]);
  const modes = (Array.isArray(variants) ? variants : []).map((variant) =>
    isRecord(variant) ? str(variant.id, str(variant.mode, str(variant.value))) : str(variant)
  );
  app.list({
    title: "Thinking",
    empty: "This model has no thinking levels",
    items: modes.filter(Boolean).map((mode) => ({
      label: mode,
      run: () => {
        app.closeAll();
        app.attempt(() => app.call("setChatThinkingMode", { mode }), `Thinking: ${mode}`);
      }
    }))
  });
}

/** The settings patch for one credential field as the runtime's provider list names it. */
async function credentialPatch(app: App, setting: string, value: string): Promise<unknown> {
  if (setting.startsWith("map:")) {
    const [, table, key] = setting.split(":");
    return { [table!]: { [key!]: value } };
  }
  const custom = /^customProvider(BaseUrl|ApiKey)$/.exec(setting);
  if (!custom) return { [setting]: value };
  const settings = await app.call("getSettings");
  const slots = records(settings, "customProviders");
  const previous = slots.find((slot) => slot.id === "default") ?? { id: "default" };
  const field = custom[1] === "BaseUrl" ? "baseUrl" : "apiKey";
  return {
    customProviders: [
      ...slots.filter((slot) => slot.id !== "default"),
      { ...previous, [field]: value }
    ]
  };
}

async function save(app: App, settings: unknown, done: string): Promise<void> {
  await app.call("updateSettings", { settings });
  app.say(done);
}

async function provider(app: App, entry: Record<string, unknown>): Promise<void> {
  const id = str(entry.id);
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
            await save(app, { provider: id }, `Provider: ${str(entry.name, id)}`);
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
                  const patch = await credentialPatch(app, str(field.setting), value);
                  await save(app, patch, `${name} set`);
                }),
              secret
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
