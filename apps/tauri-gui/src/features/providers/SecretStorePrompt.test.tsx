// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SecretStorePrompt } from "./SecretStorePrompt.js";
import type { SecretStoreActions, SecretStoreStatus } from "./secret-store.js";

const ASK: SecretStoreStatus = { store: null, localKeyConsent: null, envConsent: false };

function actionsFor(status: SecretStoreStatus): SecretStoreActions {
  return {
    status: vi.fn(async () => status),
    setLocalKeyConsent: vi.fn(async (localKey: boolean) => ({
      ...status,
      localKeyConsent: localKey
    }))
  };
}

afterEach(cleanup);

describe("SecretStorePrompt", () => {
  it("asks once when no store exists and nobody answered", async () => {
    render(<SecretStorePrompt mode="light" actions={actionsFor(ASK)} suppressed={false} />);
    expect(
      await screen.findByRole("alertdialog", { name: "Encrypt your keys on this computer?" })
    ).toBeTruthy();
    expect(screen.getByText(/found no system keyring/)).toBeTruthy();
  });

  it.each([
    ["an OS store exists", { ...ASK, store: "secret-service" as const }],
    ["an answer is recorded", { ...ASK, localKeyConsent: false }],
    ["the environment decided", { ...ASK, envConsent: true }]
  ])("stays closed when %s", async (_name, status) => {
    const actions = actionsFor(status);
    render(<SecretStorePrompt mode="light" actions={actions} suppressed={false} />);
    await waitFor(() => expect(actions.status).toHaveBeenCalled());
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("neither reads nor shows anything while onboarding or the connection is pending", () => {
    const actions = actionsFor(ASK);
    render(<SecretStorePrompt mode="light" actions={actions} suppressed />);
    expect(actions.status).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("seals the keys under a local key on the primary button and closes", async () => {
    const actions = actionsFor(ASK);
    render(<SecretStorePrompt mode="light" actions={actions} suppressed={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Encrypt on this computer" }));
    await waitFor(() => expect(actions.setLocalKeyConsent).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("keeps keys in memory on the secondary button and closes", async () => {
    const actions = actionsFor(ASK);
    render(<SecretStorePrompt mode="light" actions={actions} suppressed={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Until Mokun quits" }));
    await waitFor(() => expect(actions.setLocalKeyConsent).toHaveBeenCalledWith(false));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("records nothing on Escape and does not ask again this run", async () => {
    const actions = actionsFor(ASK);
    render(<SecretStorePrompt mode="light" actions={actions} suppressed={false} />);
    await screen.findByRole("alertdialog");
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(actions.setLocalKeyConsent).not.toHaveBeenCalled();
  });

  it("stays open and says why when the runtime refuses the answer", async () => {
    const actions = actionsFor(ASK);
    vi.mocked(actions.setLocalKeyConsent).mockRejectedValue(new Error("disk full"));
    render(<SecretStorePrompt mode="light" actions={actions} suppressed={false} />);
    fireEvent.click(await screen.findByRole("button", { name: "Encrypt on this computer" }));
    expect(await screen.findByText(/Could not save the choice: disk full/)).toBeTruthy();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});
