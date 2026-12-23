import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptyLibrary, engineOff, ownModel, setupOf } from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import { LocalModelsRefusal, type LocalModelActions } from "./local-model-actions.js";
import { LocalModelSetupPage } from "./LocalModelSetupPage.js";
import { useLocalModels } from "./use-local-models.js";

const onShow = vi.fn();
const onSettingsChanged = vi.fn();
const ports = {
  settings: { load: async () => ({}), save: async () => undefined },
  syncToRuntime: async () => undefined,
  chooseModel: async () => true
};

function Page({ actions }: { actions: LocalModelActions }) {
  const local = useLocalModels({
    status: engineOff,
    actions,
    ports,
    inUse: null,
    active: true,
    onSettingsChanged
  });
  return <LocalModelSetupPage mode="light" local={local} id={ownModel.id} onShow={onShow} />;
}

async function open(patch: Partial<LocalModelActions> = {}): Promise<LocalModelActions> {
  const actions = fakeLocalModelActions({
    library: async () => ({ ...emptyLibrary, models: [ownModel] }),
    ...patch
  });
  render(<Page actions={actions} />);
  await screen.findByRole("button", { name: /Compact, Q4/ });
  return actions;
}

const press = (name: string | RegExp): void =>
  void fireEvent.click(screen.getByRole("button", { name }));

describe("LocalModelSetupPage", () => {
  beforeEach(() => {
    onShow.mockClear();
    onSettingsChanged.mockClear();
  });

  it("shows nothing to apply until something is changed, and discards", async () => {
    await open();
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    fireEvent.change(screen.getByRole("slider"), { target: { value: "7" } });
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
    expect(screen.getByText("About 100 pages, 65k tokens")).toBeTruthy();
    press("Discard");
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });

  it("saves only what differs from automatic and reads the settings again", async () => {
    const actions = await open();
    const table = screen.getByRole("switch", { name: "Read the word table from the SSD" });
    fireEvent.click(table);
    fireEvent.click(table);
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    fireEvent.click(table);
    press("Apply");
    await waitFor(() => expect(onSettingsChanged).toHaveBeenCalled());
    expect(actions.customize).toHaveBeenCalledWith(ownModel.id, { tableOnDisk: false });
    expect(actions.download).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Apply" })).toBeNull());
  });

  it("works out another version by its size and downloads it with the choices saved", async () => {
    const actions = await open();
    expect(screen.queryByRole("button", { name: /Q16/ })).toBeNull();
    press(/Compact, Q4/);
    await waitFor(() =>
      expect(actions.setup).toHaveBeenLastCalledWith(ownModel.id, {}, 18_300_000_000)
    );
    press("Download");
    await waitFor(() => expect(onShow).toHaveBeenCalledWith(null));
    expect(actions.customize).toHaveBeenCalledWith("acme/Heron-30B-GGUF:Q4_K_M", {});
    expect(actions.download).toHaveBeenCalledWith("acme/Heron-30B-GGUF", "Q4_K_M");
  });

  it("names the start option that is not allowed and does not apply it", async () => {
    await open({ setup: async (_id, choices) => setupOf(choices) });
    fireEvent.change(screen.getByRole("textbox", { name: "Extra start options" }), {
      target: { value: "--port 9000" }
    });
    expect(await screen.findByText("--port cannot be used here.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply" })).toHaveProperty("disabled", true);
  });

  it("keeps the choices and says why when the runtime refuses", async () => {
    await open({ customize: async () => Promise.reject(new LocalModelsRefusal("refused")) });
    fireEvent.click(screen.getByRole("switch", { name: "Read the word table from the SSD" }));
    press("Apply");
    expect(await screen.findByText("One of the extra start options is not allowed.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Apply" })).toBeTruthy();
  });
});
