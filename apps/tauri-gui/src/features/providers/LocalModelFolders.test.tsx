// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalLibraryView } from "@mokun/runtime/ipc/browser";
import {
  emptyLibrary,
  engineOff,
  otherAppsModel,
  standardFolder
} from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import type { LocalModelActions } from "../local-models/local-model-actions.js";
import { OtherAppsRow } from "../local-models/OtherAppsRow.js";
import { useLocalModels } from "../local-models/use-local-models.js";
import { LocalModelFolders } from "./LocalModelFolders.js";

afterEach(cleanup);

const added = {
  ...standardFolder,
  path: "/mnt/data/gguf",
  standard: false,
  downloads: false,
  models: 4
};
const library: LocalLibraryView = { ...emptyLibrary, folders: [standardFolder, added] };
const use = vi.fn();

function Screen({ actions, row }: { actions: LocalModelActions; row?: boolean }) {
  const local = useLocalModels({
    status: engineOff,
    actions,
    ports: {
      settings: { load: async () => ({}), save: async () => undefined },
      syncToRuntime: async () => undefined,
      chooseModel: async () => true
    },
    inUse: null,
    active: true,
    onSettingsChanged: () => undefined
  });
  return row ? (
    <OtherAppsRow
      mode="light"
      local={local}
      apps={local.library?.otherApps ?? []}
      inUse={null}
      sharesFolder
      onUse={use}
    />
  ) : (
    <LocalModelFolders mode="light" local={local} settings={null} />
  );
}

async function openMenu(name: string): Promise<void> {
  fireEvent.click(await screen.findByRole("button", { name: `More for ${name}` }));
}

describe("the folders Mokun finds models in", () => {
  it("adds any number of folders without touching the place for downloads", async () => {
    const actions = fakeLocalModelActions({ pickFolder: vi.fn(async () => "grant-1") });
    render(<Screen actions={actions} />);
    fireEvent.click(await screen.findByRole("button", { name: "Add folder…" }));
    await waitFor(() => expect(actions.takeFolder).toHaveBeenCalledWith("grant-1", "search"));
    expect(actions.pickFolder).toHaveBeenCalledWith("search");
  });

  it("makes an added folder the place for new models, shows it, and takes it out", async () => {
    const actions = fakeLocalModelActions({ library: async () => library });
    render(<Screen actions={actions} />);
    await openMenu("gguf");
    fireEvent.click(await screen.findByText("Put new models here"));
    await waitFor(() => expect(actions.useFolder).toHaveBeenCalledWith(added.path, "downloads"));
    await openMenu("gguf");
    fireEvent.click(await screen.findByText("Open folder"));
    await waitFor(() => expect(actions.openFolder).toHaveBeenCalledWith(added.path));
    await openMenu("gguf");
    fireEvent.click(await screen.findByText("Remove from list"));
    await waitFor(() => expect(actions.useFolder).toHaveBeenCalledWith(added.path, "none"));
  });

  it("keeps Mokun's own folder in the list", async () => {
    render(<Screen actions={fakeLocalModelActions({ library: async () => library })} />);
    await openMenu("Mokun models");
    expect(await screen.findByText("Open folder")).toBeTruthy();
    expect(screen.queryByText("Remove from list")).toBeNull();
    expect(screen.queryByText("Put new models here")).toBeNull();
  });

  it("looks again when the user comes back to Mokun", async () => {
    const read = vi.fn(async () => library);
    render(<Screen actions={fakeLocalModelActions({ library: read })} />);
    await screen.findByText("gguf");
    const before = read.mock.calls.length;
    fireEvent(window, new Event("focus"));
    await waitFor(() => expect(read.mock.calls.length).toBe(before + 1));
  });
});

describe("models that are here already", () => {
  it("asks for a folder where nothing was found, then shows what is in it", async () => {
    let shown: LocalLibraryView = { ...emptyLibrary, otherApps: [] };
    const actions = fakeLocalModelActions({
      library: async () => shown,
      pickFolder: async () => "grant-1",
      takeFolder: async () => {
        shown = { ...library, otherApps: [], models: [{ ...otherAppsModel, source: "folder" }] };
      }
    });
    render(<Screen actions={actions} row />);
    expect(await screen.findByText("Name the folder they are in")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add folder…" }));
    const list = await screen.findByRole("dialog", { name: "Models you already have" });
    fireEvent.click(within(list).getByText(otherAppsModel.name));
    expect(use).toHaveBeenCalledWith(otherAppsModel.id);
  });
});
