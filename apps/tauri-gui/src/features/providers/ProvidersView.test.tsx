// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach } from "vitest";
import { ProvidersView } from "./ProvidersView.js";
import type { ProviderActions, ProviderSettingsActions } from "./provider-actions.js";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import {
  emptyLibrary,
  engineOff,
  otherAppsModel,
  ownModel
} from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";

afterEach(cleanup);

const entry = (id: string, name: string, patch: Record<string, unknown> = {}) => ({
  id,
  name,
  description: `${name} models`,
  isLocal: false,
  requiresApiKey: true,
  defaultBaseUrl: "",
  isActive: false,
  keyedCredentials: true,
  ...patch
});

const apiKey = (setting: string) => ({
  kind: "apiKey",
  setting,
  placeholder: "…",
  secret: true as const
});

const entries = [
  entry("lmstudio", "LM Studio", {
    isLocal: true,
    isActive: true,
    keyedCredentials: undefined,
    credentialFields: [
      { kind: "baseUrl", setting: "lmStudioBaseUrl", placeholder: "http://localhost:1234/v1" },
      { ...apiKey("map:providerApiKeys:lmstudio"), optional: true as const }
    ]
  }),
  entry("anthropic", "Anthropic", { credentialFields: [apiKey("anthropicApiKey")] })
];

const connected: ConnectedProviderRow[] = [
  {
    provider: "lmstudio",
    label: "LM Studio",
    kind: "local",
    enabledModelCount: 2,
    credential: "notRequired",
    isLive: true,
    selfHosted: true
  },
  {
    provider: "anthropic",
    label: "Anthropic",
    kind: "apiKey",
    enabledModelCount: 1,
    credential: "rejected",
    isLive: false,
    selfHosted: false
  }
];

function actions(patch: Partial<ProviderActions> = {}): ProviderActions {
  return {
    list: async () => entries,
    test: async () => ({ success: true, models: ["m1"] }),
    getModels: async () => ({ models: ["qwen", "gemma"] }),
    discoverLocalServers: async () => [],
    removeProvider: async () => ({ switchedTo: null }),
    localModels: fakeLocalModelActions(),
    ...patch
  };
}

function settings(
  save = vi.fn(async (_next: Record<string, unknown>) => undefined)
): ProviderSettingsActions {
  return {
    load: async () => ({
      provider: "lmstudio",
      lmStudioBaseUrl: "http://127.0.0.1:1234/v1",
      enabledModels: [
        { provider: "lmstudio", model: "qwen" },
        { provider: "lmstudio", model: "gemma" },
        { provider: "anthropic", model: "sonnet" }
      ]
    }),
    save
  };
}

function view(props: Partial<Parameters<typeof ProvidersView>[0]> = {}) {
  return (
    <ProvidersView
      mode="light"
      actions={actions()}
      settingsActions={settings()}
      credentialBridge={null}
      platform="windows"
      activeModel="qwen"
      availableModels={["qwen"]}
      connectedProviders={connected}
      onChanged={() => {}}
      {...props}
    />
  );
}

describe("ProvidersView", () => {
  it("lists All models and the providers by group, with a status word only where the user must act", async () => {
    render(view());
    const list = await screen.findByRole("listbox", { name: "Providers" });
    const options = within(list).getAllByRole("option");
    expect(options.map((o) => o.getAttribute("aria-label"))).toEqual([
      "All models, 3 models",
      "LM Studio, 2 models, selected",
      "Anthropic, Key rejected"
    ]);
    expect(within(list).queryByText("In use")).toBeNull();
    const headers = ["Self-hosted", "Cloud"].map((name) => within(list).getByText(name));
    const rows = within(list).getAllByRole("option");
    expect(headers[0]!.compareDocumentPosition(rows[1]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(headers[1]!.compareDocumentPosition(rows[2]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByRole("button", { name: "Save provider settings" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Fetch models" })).toBeNull();
  });

  it("draws the declared fields in the runtime's order with the note under the last", async () => {
    const azure = entry("azure", "Azure OpenAI", {
      keyedCredentials: undefined,
      providerNotice: "azure_deployment_names",
      credentialFields: [
        { kind: "endpoint", setting: "azureEndpoint", placeholder: "https://res.example.invalid" },
        apiKey("azureApiKey"),
        { kind: "deployments", setting: "azureDeployments", placeholder: "my-coder" }
      ]
    });
    render(
      view({
        actions: actions({ list: async () => [azure] }),
        connectedProviders: [{ ...connected[1]!, provider: "azure", label: "Azure OpenAI" }],
        credentialBridge: {
          status: async (keys) => keys.map((key) => ({ key, present: false, persistent: true })),
          set: async () => undefined,
          clear: async () => undefined
        }
      })
    );
    const list = await screen.findByRole("listbox", { name: "Providers" });
    fireEvent.click(within(list).getByRole("option", { name: /Azure OpenAI/ }));
    const endpoint = await screen.findByLabelText("Endpoint");
    const key = screen.getByLabelText("API key");
    const deployments = screen.getByLabelText("Deployments");
    expect(endpoint.compareDocumentPosition(key)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(key.compareDocumentPosition(deployments)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(endpoint.getAttribute("placeholder")).toBe("https://res.example.invalid");
    expect(screen.getByText(/your Azure deployment name/)).toBeTruthy();
  });

  it("adds a provider from the row after the list, outside the listbox", async () => {
    render(view());
    const list = await screen.findByRole("listbox", { name: "Providers" });
    const add = screen.getByRole("button", { name: "Add provider" });
    expect(list.contains(add)).toBe(false);
    expect(list.compareDocumentPosition(add)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    fireEvent.click(add);
    expect(await screen.findByRole("dialog", { name: "Add provider" })).toBeTruthy();
  });

  it("saves a valid address when focus leaves, and shows an invalid one without saving", async () => {
    const save = vi.fn(async (_next: Record<string, unknown>) => undefined);
    render(view({ settingsActions: settings(save) }));
    const field = (await screen.findByLabelText("Base URL")) as HTMLInputElement;
    fireEvent.change(field, { target: { value: "http://127.0.0.1:99999/v1" } });
    fireEvent.blur(field);
    expect(await screen.findByText(/Port must be between 1 and 65535/)).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "http://127.0.0.1:8080/v1" } });
    fireEvent.blur(field);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0]).toMatchObject({ lmStudioBaseUrl: "http://127.0.0.1:8080/v1" });
  });

  it("selects a provider with the arrow keys and shows its paused model", async () => {
    const bridge = {
      status: async (keys: string[]) =>
        keys.map((key) => ({ key, present: true, persistent: true })),
      set: async () => undefined,
      clear: async () => undefined
    };
    render(view({ credentialBridge: bridge }));
    const list = await screen.findByRole("listbox", { name: "Providers" });
    const selected = within(list).getByRole("option", { selected: true });
    fireEvent.keyDown(selected, { key: "ArrowDown" });
    expect(await screen.findByText("Saved key was rejected")).toBeTruthy();
    expect(screen.getByRole("switch", { name: "sonnet, paused, needs key" })).toBeTruthy();
    expect(screen.getByText("Paused")).toBeTruthy();
  });

  it("asks once before the model chats run on is turned off", async () => {
    const save = vi.fn(async () => undefined);
    render(
      view({
        settingsActions: settings(save),
        modelChoices: [
          { provider: "lmstudio", providerLabel: "LM Studio", model: "qwen" },
          { provider: "lmstudio", providerLabel: "LM Studio", model: "gemma" }
        ]
      })
    );
    fireEvent.click(await screen.findByRole("switch", { name: "qwen" }));
    expect(await screen.findByText("Chats run on this model")).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Turn off and switch" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });

  it("removes a provider after the dialog: the runtime first, then its key", async () => {
    const removeProvider = vi.fn(async () => ({ switchedTo: null }));
    const clear = vi.fn(async () => undefined);
    const bridge = {
      status: async (keys: string[]) =>
        keys.map((key) => ({ key, present: true, persistent: true })),
      set: async () => undefined,
      clear
    };
    render(view({ actions: actions({ removeProvider }), credentialBridge: bridge }));
    const list = await screen.findByRole("listbox", { name: "Providers" });
    fireEvent.keyDown(within(list).getByRole("option", { selected: true }), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("button", { name: "Remove Anthropic" }));
    fireEvent.click(await screen.findByRole("button", { name: "Remove" }));
    await waitFor(() => expect(clear).toHaveBeenCalledTimes(1));
    expect(removeProvider).toHaveBeenCalledWith("anthropic");
    // Cleared from the keyring too, so no later hand-over brings it back.
    expect(clear).toHaveBeenCalledWith("anthropicApiKey");
    expect(removeProvider.mock.invocationCallOrder[0]).toBeLessThan(
      clear.mock.invocationCallOrder[0]!
    );
  });

  it("puts Remove in the header beside Check again and shows each All models group's logo", async () => {
    render(view());
    const list = await screen.findByRole("listbox", { name: "Providers" });
    const header = (await screen.findByRole("heading", { name: "LM Studio" })).closest("header");
    expect(within(header as HTMLElement).getByRole("button", { name: "Check again" })).toBeTruthy();
    expect(
      within(header as HTMLElement).getByRole("button", { name: "Remove LM Studio" })
    ).toBeTruthy();
    fireEvent.click(within(list).getAllByRole("option")[0] as HTMLElement);
    const group = await screen.findByRole("region", { name: "LM Studio" });
    // A monochrome logo is a masked span (ProviderIcon), a coloured one an img.
    const logoSlot = group.querySelector("h3")?.previousElementSibling;
    expect(logoSlot?.querySelector("img, svg, span[aria-hidden='true']")).toBeTruthy();
  });

  it("waits with the loading state until the runtime reports connectedProviders", async () => {
    render(view({ connectedProviders: null }));
    expect(await screen.findByRole("status", { name: "Loading providers" })).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("is the setup itself when nothing is connected", async () => {
    render(view({ connectedProviders: [] }));
    expect(await screen.findByText("Connect a model to start")).toBeTruthy();
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});

describe("Mokun's own engine among the providers", () => {
  const models = fakeLocalModelActions({
    library: async () => ({ ...emptyLibrary, models: [ownModel, otherAppsModel] })
  });

  async function openEngine(props: Partial<Parameters<typeof ProvidersView>[0]> = {}) {
    render(view({ localEngine: engineOff, actions: actions({ localModels: models }), ...props }));
    fireEvent.click(await screen.findByRole("option", { name: /^Mokun/ }));
  }

  it("leads the list before its first model, with a plain count and no call to act", async () => {
    render(view({ localEngine: engineOff }));
    const list = await screen.findByRole("listbox", { name: "Providers" });
    const names = within(list)
      .getAllByRole("option")
      .map((option) => option.getAttribute("aria-label"));
    expect(names[1]).toBe("Mokun, 0 models");
  });

  it("puts a model into the chat menu with its switch", async () => {
    const save = vi.fn(async (_next: Record<string, unknown>) => undefined);
    await openEngine({ settingsActions: settings(save) });
    fireEvent.click(await screen.findByRole("switch", { name: /Heron 30B/ }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]?.[0].enabledModels).toContainEqual(
      expect.objectContaining({ provider: "mokun", model: ownModel.id })
    );
  });

  it("deletes only its own files, after asking", async () => {
    await openEngine();
    fireEvent.click(await screen.findByRole("button", { name: /More.*Osprey/ }));
    expect(await screen.findByText("Customize…")).toBeTruthy();
    expect(screen.queryByText("Delete…")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /More.*Heron/ }));
    fireEvent.click(await screen.findByText("Delete…"));
    expect(models.remove).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
    expect(models.remove).toHaveBeenCalledWith(ownModel.id);
  });

  it("offers a model to download where nothing is set up", async () => {
    render(view({ localEngine: engineOff, connectedProviders: [] }));
    expect(await screen.findByRole("region", { name: "Heron 30B" })).toBeTruthy();
    expect(screen.getByText("Models you already have")).toBeTruthy();
    expect(screen.queryByRole("listbox", { name: "Providers" })).toBeNull();
  });

  it("does not exist in a build without the engine", async () => {
    render(view());
    await screen.findByRole("listbox", { name: "Providers" });
    expect(screen.queryByRole("option", { name: /^Mokun/ })).toBeNull();
  });
});
