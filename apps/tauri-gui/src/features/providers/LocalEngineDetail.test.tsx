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

  it("signs in and out at Hugging Face beside the folders", async () => {
    const out = open();
    fireEvent.click(await screen.findByText("Folders and engine"));
    fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
    expect(out.changeHubAccount).toHaveBeenCalledWith("signIn");
    cleanup();
    const signedIn = open({ account: { state: "signed-in", name: "alice" } });
    fireEvent.click(await screen.findByText("Folders and engine"));
    expect(await screen.findByText("Signed in as alice")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(signedIn.changeHubAccount).toHaveBeenCalledWith("signOut");
  });

  it("offers to delete what the engine saved only where there is something", async () => {
    const patch: Partial<LocalLibraryView> = { savedBytes: 1_900_000_000 };
    const actions = open({}, patch);
    vi.mocked(actions.clearSaved).mockImplementation(async () => {
      patch.savedBytes = 0;
    });
    fireEvent.click(await screen.findByText("Folders and engine"));
    expect(await screen.findByText(/^1\.9\sGB\. Without it/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(actions.clearSaved).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("button", { name: "Delete" })).toBeNull());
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

  it("lists the other downloads while the offer shows the first", async () => {
    const row = { bytes: 1, totalBytes: 9, phase: "waiting" as const, maker: "wren-labs" };
    const downloads = [
      { ...row, id: "acme/Finch-9B-GGUF:Q4_0", name: "Finch 9B" },
      { ...row, id: "acme/Wren-4B-GGUF:Q8_0", name: "Wren 4B" }
    ];
    open({ downloads }, { models: [] });
    expect(await screen.findByText("Wren 4B")).toBeTruthy();
    expect(screen.queryByText("No models yet")).toBeNull();
  });

  it("says why the models cannot be read, and asks again", async () => {
    const actions = fakeLocalModelActions();
    vi.mocked(actions.library).mockRejectedValueOnce(new Error("The runtime is busy."));
    render(
      <WithLocalModels actions={actions} status={engineOff}>
        {(local) => (
          <LocalEngineDetail
            mode="light"
            local={local}
            settings={null}
            checked={[]}
            choices={[]}
            live={{ provider: "", model: "" }}
            onToggle={vi.fn()}
          />
        )}
      </WithLocalModels>
    );
    expect(await screen.findByText("The runtime is busy.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Models")).toBeTruthy();
    expect(screen.queryByText("The runtime is busy.")).toBeNull();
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
