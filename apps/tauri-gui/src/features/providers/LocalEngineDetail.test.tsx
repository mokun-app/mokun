// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalEngineStatus, LocalLibraryView } from "@mokun/runtime/ipc/browser";
import { emptyLibrary, engineOff, ownModel } from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import { WithLocalModels } from "../../test/local-models-harness.js";
import { LocalEngineDetail } from "./LocalEngineDetail.js";

afterEach(cleanup);

const other = { ...ownModel, id: "acme/Wren-4B-GGUF:Q8_0", name: "Wren 4B", maker: "wren-labs" };
const library: LocalLibraryView = { ...emptyLibrary, models: [ownModel, other] };

function open(status: Partial<LocalEngineStatus> = {}, patch: Partial<LocalLibraryView> = {}) {
  const actions = fakeLocalModelActions({ library: async () => ({ ...library, ...patch }) });
  render(
    <WithLocalModels actions={actions} status={{ ...engineOff, ...status }}>
      {(local) => (
        <LocalEngineDetail
          mode="light"
          local={local}
          settings={null}
          checked={[]}
          choices={[
            { provider: "mokun", providerLabel: "Mokun", model: ownModel.id },
            {
              provider: "example",
              providerLabel: "Example Cloud",
              model: "finch-1",
              displayName: "Finch 1"
            }
          ]}
          live={{ provider: "mokun", model: ownModel.id }}
          onToggle={vi.fn()}
        />
      )}
    </WithLocalModels>
  );
  return actions;
}

describe("LocalEngineDetail", () => {
  it("shows what the engine does once, on the model it does it with", async () => {
    const actions = open({ phase: "ready", model: ownModel.id, usedMiB: 29_700 });
    await screen.findByText(ownModel.name);
    expect(screen.getAllByRole("status")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Unload" }));
    await waitFor(() => expect(actions.unload).toHaveBeenCalled());
  });

  it("still says so when the files of the model are gone", async () => {
    open({ phase: "failed", model: "acme/Gone-7B-GGUF:Q8_0", failureText: "The file is gone." });
    await screen.findByText(ownModel.name);
    expect(screen.getByRole("status").textContent).toBe("The file is gone.");
  });

  it("shows the engine's own words only when asked", async () => {
    const log = "error loading model: tensor 'blk.0' has wrong shape";
    const actions = open({ phase: "failed", model: ownModel.id, hasLog: true });
    vi.mocked(actions.log).mockResolvedValue(log);
    fireEvent.click(await screen.findByRole("button", { name: "Show log" }));
    expect((await screen.findByLabelText("Engine log")).textContent).toBe(log);
    fireEvent.click(screen.getByRole("button", { name: "Hide log" }));
    expect(screen.queryByLabelText("Engine log")).toBeNull();
  });

  it("says before deleting the model in use where chats go", async () => {
    open();
    fireEvent.click(await screen.findByRole("button", { name: `More for ${ownModel.name}` }));
    fireEvent.click(await screen.findByText("Delete…"));
    expect(await screen.findByText(/Chats switch to Finch 1 from Example Cloud\./)).toBeTruthy();
  });

  it("points at a model's file", async () => {
    const actions = open();
    fireEvent.click(await screen.findByRole("button", { name: "More for Wren 4B" }));
    fireEvent.click(await screen.findByText("Show in folder"));
    await waitFor(() => expect(actions.showFile).toHaveBeenCalledWith(other.file));
  });

  it("keeps folders and engine on a page of their own", async () => {
    const actions = open({}, { engine: { path: "/opt/llama/llama-server", found: true } });
    expect(await screen.findByText(ownModel.name)).toBeTruthy();
    expect(screen.queryByText("Model folders")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Folders and engine/ }));
    expect(screen.getByText("Model folders")).toBeTruthy();
    expect(screen.getByText("llama-server")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Choose file…" }));
    await waitFor(() => expect(actions.pickEngineFile).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Mokun" }));
    expect(await screen.findByText(ownModel.name)).toBeTruthy();
  });
});
