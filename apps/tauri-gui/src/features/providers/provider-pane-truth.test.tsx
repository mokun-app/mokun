// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ProvidersView } from "./ProvidersView.js";
import type { ProviderActions } from "./provider-actions.js";
import type { ConnectedProviderRow } from "../../domain/connected-providers.js";
import type { CredentialBridge } from "../../infrastructure/tauri/credential-bridge.js";
import { readSettingString } from "./provider-settings-model.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";

afterEach(cleanup);

const custom = (id: string, name: string) => ({
  id,
  name,
  description: "Any OpenAI-compatible endpoint",
  isLocal: false,
  requiresApiKey: false,
  defaultBaseUrl: "",
  isActive: false,
  credentialFields: [
    { kind: "baseUrl", setting: `slot:${id}:baseUrl`, placeholder: "https://your-endpoint/v1" },
    {
      kind: "apiKey",
      setting: `slot:${id}:apiKey`,
      placeholder: "…",
      optional: true as const,
      secret: true as const
    }
  ]
});

const row = (provider: string, label: string, patch: Partial<ConnectedProviderRow> = {}) => ({
  provider,
  label,
  kind: "custom" as const,
  enabledModelCount: 0,
  credential: "notRequired" as const,
  isLive: false,
  selfHosted: false,
  ...patch
});

/** What the runtime answers for an endpoint it cannot reach: its chat's models beside the error. */
const fallback = async () => ({
  models: ["fake-coder", "fake-small"],
  error: "Failed to parse URL from /models"
});

const bridge = (persistent: boolean): CredentialBridge => ({
  status: async (keys) => keys.map((key) => ({ key, present: true, persistent })),
  set: async () => undefined,
  clear: async () => undefined
});

interface Setup {
  baseUrl?: string;
  checked?: string[];
  getModels?: ProviderActions["getModels"];
  credentials?: CredentialBridge | null;
}

function pane({ baseUrl = "", checked = [], getModels = fallback, credentials = null }: Setup) {
  const actions: ProviderActions = {
    list: async () => [custom("custom:box", "Bench box")],
    test: async () => ({ success: true }),
    getModels,
    discoverLocalServers: async () => [],
    removeProvider: async () => ({ switchedTo: null }),
    localModels: fakeLocalModelActions()
  };
  return (
    <ProvidersView
      mode="light"
      actions={actions}
      settingsActions={{
        load: async () => ({
          provider: "custom:box",
          customProviders: [{ id: "box", name: "Bench box", baseUrl }],
          enabledModels: checked.map((model) => ({ provider: "custom:box", model }))
        }),
        save: async () => undefined
      }}
      credentialBridge={credentials}
      platform="windows"
      activeModel={null}
      availableModels={[]}
      connectedProviders={[row("custom:box", "Bench box", { enabledModelCount: checked.length })]}
      catalogStatus={[
        {
          provider: "custom:box",
          state: "unreachable",
          modelCount: 0,
          catalogFetchedAt: null,
          lastError: "Failed to parse URL from /models"
        } as never
      ]}
      onChanged={() => {}}
    />
  );
}

async function open(): Promise<void> {
  const list = await screen.findByRole("listbox", { name: "Providers" });
  fireEvent.click(within(list).getByRole("option", { name: /Bench box/ }));
}

describe("a custom endpoint without an address", () => {
  it("is not set up yet: no request, no transport error, no other slot's models", async () => {
    const getModels = vi.fn(fallback);
    render(pane({ getModels }));
    await open();
    expect((await screen.findAllByText("Not set up yet")).length).toBeGreaterThan(0);
    expect(screen.getByText("Models appear once a base URL is entered.")).toBeTruthy();
    expect(screen.queryByText("Offline")).toBeNull();
    expect(screen.queryByText(/Failed to parse URL/)).toBeNull();
    expect(screen.queryByText("fake-coder")).toBeNull();
    expect(screen.queryByRole("button", { name: "Check again" })).toBeNull();
    expect(getModels).not.toHaveBeenCalled();
  });
});

describe("a custom endpoint that does not answer", () => {
  it("says so once and lists none of the runtime's fallback models", async () => {
    const getModels = vi.fn(fallback);
    render(pane({ baseUrl: "http://127.0.0.1:9/v1", getModels }));
    await open();
    await waitFor(() => expect(getModels).toHaveBeenCalled());
    await waitFor(() => expect(screen.getAllByText(/Failed to parse URL/)).toHaveLength(1));
    expect(screen.queryByText("fake-coder")).toBeNull();
  });

  it("reads an extra slot's stored address", () => {
    const settings = { customProviders: [{ id: "box", baseUrl: "http://box/v1" }] };
    expect(readSettingString(settings, "slot:custom:box:baseUrl")).toBe("http://box/v1");
  });
});

describe("a short model list", () => {
  it("keeps every offered model once one is checked", async () => {
    render(
      pane({
        baseUrl: "http://127.0.0.1:9/v1",
        checked: ["fake-coder"],
        getModels: async () => ({ models: ["fake-coder", "fake-small"] })
      })
    );
    await open();
    expect(await screen.findByText("fake-small")).toBeTruthy();
    expect(screen.getByText("fake-coder")).toBeTruthy();
  });
});

describe("where the key lives", () => {
  it("says Kept until Mokun quits while the shell holds it in memory only", async () => {
    render(pane({ baseUrl: "http://127.0.0.1:9/v1", credentials: bridge(false) }));
    await open();
    expect(await screen.findByText("Kept until Mokun quits")).toBeTruthy();
    expect(screen.queryByText(/Credential Manager/)).toBeNull();
  });

  it("names the store when the key is stored", async () => {
    render(pane({ baseUrl: "http://127.0.0.1:9/v1", credentials: bridge(true) }));
    await open();
    expect(await screen.findByText(/Saved in Windows Credential Manager/)).toBeTruthy();
  });
});
