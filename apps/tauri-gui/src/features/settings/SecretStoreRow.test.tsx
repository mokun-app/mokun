// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SecretStoreActions, SecretStoreStatus } from "../providers/secret-store.js";
import { SecretStoreRow } from "./SecretStoreRow.js";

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

describe("SecretStoreRow", () => {
  it("is absent where the system has a keyring", async () => {
    const actions = actionsFor({
      store: "secret-service",
      localKeyConsent: null,
      envConsent: false
    });
    const { container } = render(<SecretStoreRow mode="light" actions={actions} />);
    await waitFor(() => expect(actions.status).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("shows the recorded answer and changes it", async () => {
    const actions = actionsFor({ store: null, localKeyConsent: false, envConsent: false });
    render(<SecretStoreRow mode="light" actions={actions} />);
    const toggle = await screen.findByRole("switch", { name: "Encrypt keys on this computer" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    await waitFor(() => expect(actions.setLocalKeyConsent).toHaveBeenCalledWith(true));
    await waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
  });

  it("is read-only and on when the environment decided", async () => {
    const actions = actionsFor({ store: null, localKeyConsent: null, envConsent: true });
    render(<SecretStoreRow mode="light" actions={actions} />);
    const toggle = await screen.findByRole("switch", { name: "Encrypt keys on this computer" });
    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(
      (toggle as HTMLButtonElement).disabled || toggle.getAttribute("aria-disabled") === "true"
    ).toBe(true);
    expect(screen.getByText(/Decided by the environment/)).toBeTruthy();
    fireEvent.click(toggle);
    expect(actions.setLocalKeyConsent).not.toHaveBeenCalled();
  });

  it("names the failure beside the row", async () => {
    const actions = actionsFor({ store: null, localKeyConsent: false, envConsent: false });
    vi.mocked(actions.setLocalKeyConsent).mockRejectedValue(new Error("no write access"));
    render(<SecretStoreRow mode="light" actions={actions} />);
    fireEvent.click(await screen.findByRole("switch", { name: "Encrypt keys on this computer" }));
    expect(await screen.findByText(/Could not save the choice: no write access/)).toBeTruthy();
  });
});
