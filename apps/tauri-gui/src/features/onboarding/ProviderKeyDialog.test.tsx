// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { OnboardingDeps } from "./onboarding-deps.js";
import { ProviderKeyDialog } from "./ProviderKeyDialog.js";

function fakeDeps(testModels: string[] = ["alpha-7b", "beta-13b"]) {
  let record: Record<string, unknown> = { theme: "dark" };
  const credentials = {
    status: async () => [],
    set: vi.fn(async () => {}),
    clear: vi.fn(async () => {})
  };
  const settings = {
    load: async () => record,
    save: async (next: Record<string, unknown>) => {
      record = next;
    }
  };
  const deps = {
    providers: {
      list: async () => [],
      test: vi.fn(async () => ({ success: true, models: testModels })),
      getModels: async () => ({ models: [] }),
      discoverLocalServers: async () => []
    },
    settings,
    setup: {
      settings,
      providers: {
        test: async (provider?: string) => deps.providers.test(provider),
        getModels: async () => ({ models: [] })
      },
      credentials,
      syncToRuntime: vi.fn(async () => {}),
      chooseModel: vi.fn(async () => true)
    },
    openUrl: vi.fn()
  } as unknown as OnboardingDeps;
  return { deps, credentials, record: () => record };
}

function open(deps: OnboardingDeps) {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  render(
    <ProviderKeyDialog
      mode="light"
      target={{ kind: "server" }}
      deps={deps}
      onClose={onClose}
      onSaved={onSaved}
    />
  );
  return { onClose, onSaved };
}

const fill = (label: string, value: string): void => {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
};

describe("ProviderKeyDialog for an OpenAI-compatible server", () => {
  it("keeps Fetch off until the address is a valid http(s) URL", () => {
    open(fakeDeps().deps);
    const fetch = screen.getByRole("button", { name: "Fetch models" });
    expect((fetch as HTMLButtonElement).disabled).toBe(true);
    fill("Base URL", "gateway.example.test/v1");
    expect(screen.getByText(/starts with http/)).toBeTruthy();
    expect((fetch as HTMLButtonElement).disabled).toBe(true);
    fill("Base URL", "http://192.168.4.20:8000/v1");
    expect((fetch as HTMLButtonElement).disabled).toBe(false);
  });

  it("saves the slot, stores the key and drops it from the field, then enables the checked models", async () => {
    const { deps, credentials, record } = fakeDeps();
    const { onClose, onSaved } = open(deps);
    fill("Base URL", "http://192.168.4.20:8000/v1");
    fill("API key (optional)", "sk-test-1");
    fill("Name (optional)", "Lab box");
    fireEvent.click(screen.getByRole("button", { name: "Fetch models" }));
    await screen.findByText("alpha-7b");

    const slot = (record().customProviders as Array<{ id: string }>)[0]!;
    expect(record().customProviders).toEqual([
      { id: slot.id, name: "Lab box", baseUrl: "http://192.168.4.20:8000/v1" }
    ]);
    expect(credentials.set).toHaveBeenCalledWith(`customProvider:${slot.id}:apiKey`, "sk-test-1");
    expect((screen.getByLabelText("API key (optional)") as HTMLInputElement).value).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSaved).toHaveBeenCalledWith(`custom:${slot.id}`, "alpha-7b");
    expect(record().enabledModels).toEqual([{ provider: `custom:${slot.id}`, model: "alpha-7b" }]);
    expect(credentials.clear).not.toHaveBeenCalled();
  });

  it("takes the slot and its key back on Cancel", async () => {
    const { deps, credentials, record } = fakeDeps();
    const { onClose, onSaved } = open(deps);
    fill("Base URL", "https://gateway.example.test/v1");
    fill("API key (optional)", "sk-test-2");
    fireEvent.click(screen.getByRole("button", { name: "Fetch models" }));
    await screen.findByText("alpha-7b");
    expect(record().customProviders).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(record().customProviders).toEqual([]);
    expect(credentials.clear).toHaveBeenCalledTimes(1);
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("works without a key and leaves nothing behind when it was never fetched", async () => {
    const { deps, credentials, record } = fakeDeps();
    const { onClose } = open(deps);
    fill("Base URL", "http://localhost:8080/v1");
    fireEvent.click(screen.getByRole("button", { name: "Fetch models" }));
    await screen.findByText("alpha-7b");
    expect(credentials.set).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(record().customProviders).toEqual([]);
    expect(credentials.clear).not.toHaveBeenCalled();
  });
});
