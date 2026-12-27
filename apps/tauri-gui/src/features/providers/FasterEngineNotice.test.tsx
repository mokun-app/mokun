// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LocalLibraryView } from "@mokun/runtime/ipc/browser";
import { emptyLibrary, engineOff, fasterEngines } from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import type { LocalModelActions } from "../local-models/local-model-actions.js";
import { useLocalModels } from "../local-models/use-local-models.js";
import { FasterEngineNotice } from "./FasterEngineNotice.js";

afterEach(cleanup);

const nothing = (): void => undefined;
const saved = { localEngine: { modelsDir: "/mnt/data/models", hiddenEngines: ["splash"] } };

function setup() {
  let library: LocalLibraryView = { ...emptyLibrary, faster: fasterEngines };
  const save = vi.fn(async (_next: Record<string, unknown>) => {
    library = emptyLibrary;
  });
  const actions = fakeLocalModelActions({ library: async () => library });
  const ports = {
    settings: { load: async () => saved, save },
    syncToRuntime: async () => undefined,
    chooseModel: async () => true
  };
  function Page({ calls }: { calls: LocalModelActions }) {
    const local = useLocalModels({
      status: engineOff,
      actions: calls,
      ports,
      inUse: null,
      active: true,
      onSettingsChanged: nothing
    });
    return <FasterEngineNotice mode="light" local={local} />;
  }
  render(<Page calls={actions} />);
  return { actions, save };
}

describe("FasterEngineNotice", () => {
  it("names the card and opens the engine's page", async () => {
    const { actions } = setup();
    expect((await screen.findByRole("status")).textContent).toContain(fasterEngines.card);
    fireEvent.click(screen.getByRole("button", { name: "About NInfer" }));
    expect(actions.openPage).toHaveBeenCalledWith("https://example.com/ninfer");
  });

  it("stays away once put away, and keeps the other choices", async () => {
    const { save } = setup();
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
    expect(save).toHaveBeenCalledWith(expect.anything(), {
      localEngine: {
        modelsDir: "/mnt/data/models",
        hiddenEngines: ["splash", "basalt", "ninfer"]
      }
    });
  });
});
