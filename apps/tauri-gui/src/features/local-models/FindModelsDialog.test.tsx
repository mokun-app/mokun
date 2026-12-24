// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { JSX } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { engineOff, makers, repository, searchRows } from "../../test/fixtures/local-models.js";
import { fakeLocalModelActions } from "../../test/local-model-actions-fake.js";
import { WithLocalModels } from "../../test/local-models-harness.js";
import { FindModelsDialog } from "./FindModelsDialog.js";
import type { HubAccountStatus } from "@mokun/runtime/ipc/browser";
import type { LocalModelActions } from "./local-model-actions.js";

afterEach(cleanup);

function open(patch: Partial<LocalModelActions> = {}) {
  const actions = fakeLocalModelActions(patch);
  const onClose = vi.fn();
  const dialog = (account: HubAccountStatus): JSX.Element => (
    <WithLocalModels actions={actions} status={{ ...engineOff, account }}>
      {(local) => <FindModelsDialog mode="light" local={local} onClose={onClose} />}
    </WithLocalModels>
  );
  const { rerender } = render(dialog({ state: "signed-out" }));
  return { actions, onClose, show: (account: HubAccountStatus) => rerender(dialog(account)) };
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

  describe("a model whose publisher asks for an agreement", () => {
    const closed = { ...repository, versions: [], gated: true };

    it("leads through both steps and opens by itself afterwards", async () => {
      const versions = vi.fn<LocalModelActions["versions"]>(async () => closed);
      const { actions, show } = open({ versions });
      fireEvent.click(await screen.findByRole("button", { name: "Sign in" }));
      expect(actions.changeHubAccount).toHaveBeenCalledWith("signIn");
      expect(screen.getByText("Needs your agreement first.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Download" })).toHaveProperty("disabled", true);

      show({ state: "signing-in" });
      fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
      expect(actions.changeHubAccount).toHaveBeenCalledWith("cancel");

      show({ state: "signed-in", name: "alice" });
      expect(await screen.findByText("Signed in as alice")).toBeTruthy();
      await waitFor(() => expect(versions).toHaveBeenCalledTimes(2));
      fireEvent.click(screen.getByRole("button", { name: "Open page" }));
      expect(actions.openPage).toHaveBeenCalledWith(`https://huggingface.co/${closed.repo}`);

      versions.mockImplementation(async () => repository);
      fireEvent.focus(window);
      expect(screen.getByText("Signed in as alice")).toBeTruthy();
      expect(await screen.findByRole("radiogroup", { name: "Quality" })).toBeTruthy();
    });

    it("stays on the steps when the hub does not answer the second time", async () => {
      const versions = vi.fn<LocalModelActions["versions"]>(async () => closed);
      open({ versions });
      await screen.findByText("Needs your agreement first.");
      versions.mockRejectedValue(new Error("offline"));
      fireEvent.focus(window);
      await waitFor(() => expect(versions).toHaveBeenCalledTimes(2));
      expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
      expect(screen.queryByText("offline")).toBeNull();
    });

    it("says why the sign-in did not work", async () => {
      const { show } = open({ versions: async () => closed });
      await screen.findByText("Needs your agreement first.");
      show({ state: "signed-out", failure: "declined" });
      expect((await screen.findByRole("alert")).textContent).toContain("did not allow access");
    });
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
