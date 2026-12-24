// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalEngineStatus, LocalLibraryView } from "@mokun/runtime/ipc/browser";
import {
  emptyLibrary,
  engineOff,
  ownModel,
  runningDownload,
  standardFolder,
  suggestion
} from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import { LocalModelsRefusal, type LocalModelActions } from "./local-model-actions.js";
import { LocalModelOfferCard } from "./LocalModelOfferCard.js";
import { useLocalModels } from "./use-local-models.js";

afterEach(cleanup);

const save = vi.fn(async (_next: Record<string, unknown>) => undefined);
const ports = {
  settings: { load: async () => ({ localEngine: { useOtherAppsModels: true } }), save },
  syncToRuntime: async () => undefined,
  chooseModel: async () => true
};
const nothing = (): void => undefined;

function Card({ status, actions }: { status: LocalEngineStatus; actions: LocalModelActions }) {
  const local = useLocalModels({
    status,
    actions,
    ports,
    inUse: null,
    active: true,
    onSettingsChanged: nothing
  });
  return (
    <LocalModelOfferCard
      mode="light"
      local={local}
      place="onboarding"
      onUse={(id) => void local.use(id)}
    />
  );
}

describe("LocalModelOfferCard", () => {
  it("downloads the suggested version with one click", async () => {
    const actions = fakeLocalModelActions();
    render(<Card status={engineOff} actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));
    expect(actions.download).toHaveBeenCalledWith(suggestion.repo, suggestion.version);
  });

  it("says why a download did not start", async () => {
    const actions = fakeLocalModelActions({
      download: async () => Promise.reject(new LocalModelsRefusal("unreachable"))
    });
    render(<Card status={engineOff} actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: "Download" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Hugging Face");
  });

  it("asks for a drive where the suggestion does not fit, and keeps the other choices", async () => {
    const library: LocalLibraryView = {
      ...emptyLibrary,
      folders: [{ ...standardFolder, freeBytes: 1_000_000_000 }]
    };
    const actions = fakeLocalModelActions({
      library: async () => library,
      pickFolder: async () => "grant-1"
    });
    render(<Card status={engineOff} actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: /Choose.*drive/i }));
    await waitFor(() => expect(actions.takeFolder).toHaveBeenCalledWith("grant-1", "downloads"));
  });

  it("names the folder before the download, and lets the user take another one", async () => {
    const actions = fakeLocalModelActions({ pickFolder: async () => "grant-1" });
    render(<Card status={engineOff} actions={actions} />);
    expect(await screen.findByText(/210 GB free/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change…" }));
    await waitFor(() => expect(actions.takeFolder).toHaveBeenCalledWith("grant-1", "downloads"));
  });

  it("goes from the download to the finished model without the suggestion between", async () => {
    let library = emptyLibrary;
    const actions = fakeLocalModelActions({ library: async () => library });
    const { rerender } = render(
      <Card status={{ ...engineOff, downloads: [runningDownload] }} actions={actions} />
    );
    expect(await screen.findByRole("progressbar")).toBeTruthy();
    library = { ...emptyLibrary, models: [ownModel] };
    rerender(<Card status={engineOff} actions={actions} />);
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    expect(await screen.findByRole("button", { name: "Use" })).toBeTruthy();
  });

  it("explains the suggestion and offers the smaller one", async () => {
    render(<Card status={engineOff} actions={fakeLocalModelActions()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Why this one?" }));
    expect(screen.getByRole("dialog", { name: /^The best fit for/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Smaller download" }));
    expect(screen.getByRole("region", { name: "Wren 4B" })).toBeTruthy();
  });
});

describe("Find models", () => {
  async function open(actions = fakeLocalModelActions()) {
    render(<Card status={engineOff} actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: "All models" }));
    const dialog = await screen.findByRole("dialog", { name: "Find models" });
    await within(dialog).findByRole("radiogroup", { name: "Quality" });
    return { actions, dialog: within(dialog) };
  }

  it("starts on the recommended version, downloads another one and closes", async () => {
    const { actions, dialog } = await open();
    expect(dialog.getByRole<HTMLInputElement>("radio", { name: /Q6/ }).checked).toBe(true);
    fireEvent.click(dialog.getByRole("radio", { name: /Q4/ }));
    fireEvent.click(dialog.getByRole("button", { name: "Download" }));
    expect(actions.download).toHaveBeenCalledWith(suggestion.repo, "Q4_K_M");
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Find models" })).toBeNull());
  });

  it("holds back what cannot run here until All is chosen", async () => {
    const { dialog } = await open();
    expect(dialog.queryByText("Osprey 400B")).toBeNull();
    fireEvent.click(dialog.getByRole("radio", { name: "All" }));
    expect(dialog.getByText("Osprey 400B")).toBeTruthy();
  });

  it("shows the finer steps only on request", async () => {
    const { dialog } = await open();
    expect(dialog.getAllByRole("radio", { name: /Q\d/ })).toHaveLength(5);
    fireEvent.click(dialog.getByRole("button", { name: "All 6 versions" }));
    expect(dialog.getByRole("radio", { name: /Q5_K_S/ })).toBeTruthy();
  });
});
