// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makers, searchRows } from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import { WithLocalModels } from "../../test/local-models-harness.js";
import { FindModelsDialog } from "./FindModelsDialog.js";
import type { LocalModelActions } from "./local-model-actions.js";

afterEach(cleanup);

function open(patch: Partial<LocalModelActions> = {}) {
  const actions = fakeLocalModelActions(patch);
  const onClose = vi.fn();
  render(
    <WithLocalModels actions={actions}>
      {(local) => <FindModelsDialog mode="light" local={local} onClose={onClose} />}
    </WithLocalModels>
  );
  return { actions, onClose };
}

describe("FindModelsDialog", () => {
  it("shows who made the models once the answer is there, and asks once", async () => {
    const { actions } = open();
    const list = await screen.findByRole("navigation");
    await within(list).findByText(/^Heron Labs · /);
    expect(within(list).getByText("Needs access")).toBeTruthy();
    expect(actions.makers).toHaveBeenCalledTimes(1);
    expect(actions.makers).toHaveBeenCalledWith(["heron-labs", "wren-labs", "plover"]);
  });

  it("takes the files of another packer and downloads those", async () => {
    const { actions, onClose } = open();
    fireEvent.click(await screen.findByRole("button", { name: "Packed by acme" }));
    fireEvent.click(await screen.findByText("birds"));
    await waitFor(() =>
      expect(actions.versions).toHaveBeenLastCalledWith("birds/Heron-30B-GGUF", true)
    );
    const download = await screen.findByRole("button", { name: "Download" });
    await waitFor(() => expect(download).toHaveProperty("disabled", false));
    fireEvent.click(download);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(actions.download).toHaveBeenCalledWith("birds/Heron-30B-GGUF", "Q6_K");
  });

  it("offers the rest where nothing fits", async () => {
    open({ search: async () => searchRows.filter(({ fit }) => fit === "tooLarge") });
    fireEvent.click(await screen.findByRole("button", { name: "Show all" }));
    expect(await screen.findByRole("heading", { name: "Osprey 400B" })).toBeTruthy();
  });

  it("asks again after the hub did not answer, for makers as well", async () => {
    const search = vi
      .fn<LocalModelActions["search"]>()
      .mockRejectedValueOnce(new Error("Hugging Face cannot be reached."))
      .mockResolvedValue(searchRows);
    const ask = vi
      .fn<LocalModelActions["makers"]>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(makers);
    open({ search, makers: ask });
    expect((await screen.findByRole("alert")).textContent).toContain("cannot be reached");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { name: "Heron 30B" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    expect((await screen.findAllByText(/Heron Labs/)).length).toBeGreaterThan(0);
  });
});
