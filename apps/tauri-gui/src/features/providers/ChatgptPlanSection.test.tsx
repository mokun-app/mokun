// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ChatgptPlanSection } from "./ChatgptPlanSection.js";
import {
  CHATGPT_USAGE_URL,
  type ChatgptPlanActions,
  type ChatgptPlanStatus
} from "./chatgpt-plan.js";

const LINK = "https://auth.example.test/authorize?state=abc";

function status(patch: Partial<ChatgptPlanStatus>): ChatgptPlanStatus {
  return { state: "signed_out", planUsageEnabled: false, usageUrl: CHATGPT_USAGE_URL, ...patch };
}

function actionsFor(initial: ChatgptPlanStatus): ChatgptPlanActions {
  return {
    status: vi.fn(async () => initial),
    signIn: vi.fn(async () => status({ state: "signing_in" })),
    cancel: vi.fn(async () => status({})),
    signOut: vi.fn(async () => status({})),
    openUrl: vi.fn()
  };
}

async function renderCard(actions: ChatgptPlanActions) {
  const view = render(<ChatgptPlanSection mode="light" actions={actions} />);
  await act(async () => {});
  return view;
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ChatGPT plan sign-in block", () => {
  it("offers Continue with ChatGPT and no API key or base URL field when signed out", async () => {
    const actions = actionsFor(status({}));
    const { container } = await renderCard(actions);
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(container.querySelector("input")).toBeNull();
    expect(screen.getByRole("button", { name: "Continue with ChatGPT" })).toBeTruthy();
    expect(container.textContent).toContain("included usage of your ChatGPT plan");

    fireEvent.click(screen.getByRole("button", { name: "Continue with ChatGPT" }));
    await act(async () => {});
    expect(actions.signIn).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Waiting for the browser…")).toBeTruthy();
  });

  it("says the sign-in expired when re-authentication is needed", async () => {
    await renderCard(actionsFor(status({ state: "needs_reauth", error: "refresh rejected" })));
    expect(screen.getByRole("button", { name: "Continue with ChatGPT" })).toBeTruthy();
    expect(screen.getByText(/sign-in expired/)).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("refresh rejected");
  });

  it("shows Cancel while signing in and polls once a second until the state changes", async () => {
    const actions = actionsFor(status({ state: "signing_in" }));
    vi.mocked(actions.status)
      .mockResolvedValueOnce(status({ state: "signing_in" }))
      .mockResolvedValueOnce(status({ state: "signing_in" }))
      .mockResolvedValue(
        status({ state: "signed_in", email: "mira@example.test", planUsageEnabled: true })
      );
    await renderCard(actions);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
    expect(actions.status).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(actions.status).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(screen.getByText("Signed in as mira@example.test")).toBeTruthy();

    const calls = vi.mocked(actions.status).mock.calls.length;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(actions.status).toHaveBeenCalledTimes(calls);
  });

  it("stops polling on unmount", async () => {
    const actions = actionsFor(status({ state: "signing_in" }));
    const { unmount } = await renderCard(actions);
    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(actions.status).toHaveBeenCalledTimes(1);
  });

  it("cancels a pending sign-in", async () => {
    const actions = actionsFor(status({ state: "signing_in" }));
    await renderCard(actions);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => {});
    expect(actions.cancel).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Continue with ChatGPT" })).toBeTruthy();
  });

  it("shows the account, opens the usage page and signs out", async () => {
    const actions = actionsFor(
      status({
        state: "signed_in",
        email: "mira@example.test",
        planUsageEnabled: true,
        usageUrl: "https://chatgpt.com/settings/usage"
      })
    );
    const { container } = await renderCard(actions);
    expect(screen.getByText("Signed in as mira@example.test")).toBeTruthy();
    expect(screen.getByText("Using ChatGPT plan")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continue with ChatGPT" })).toBeNull();
    expect(container.textContent).not.toContain("not enabled");

    fireEvent.click(screen.getByRole("button", { name: "Manage usage" }));
    expect(actions.openUrl).toHaveBeenCalledWith("https://chatgpt.com/settings/usage");

    fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await act(async () => {});
    expect(actions.signOut).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Continue with ChatGPT" })).toBeTruthy();
  });

  it("offers the enable path when the sign-in did not grant plan usage", async () => {
    const actions = actionsFor(
      status({ state: "signed_in", email: "mira@example.test", planUsageEnabled: false })
    );
    await renderCard(actions);
    expect(screen.getByText(/plan usage is not enabled/i)).toBeTruthy();
    expect(screen.queryByText("Using ChatGPT plan")).toBeNull();
    expect(screen.getByRole("button", { name: "Continue with ChatGPT" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" })).toBeTruthy();
  });

  it("copies a browserless sign-in link from the signed-out card", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const actions = actionsFor(status({}));
    vi.mocked(actions.signIn).mockResolvedValue(status({ state: "signing_in", signInUrl: LINK }));
    await renderCard(actions);
    expect(screen.getByRole("button", { name: "Continue with ChatGPT" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy sign-in link" }));
    await act(async () => {});
    expect(actions.signIn).toHaveBeenCalledTimes(1);
    expect(actions.signIn).toHaveBeenCalledWith({ openBrowser: false });
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(screen.getByText("Link copied")).toBeTruthy();
    expect(screen.getByText(/browser, profile or container/)).toBeTruthy();
    expect(screen.getByText("Waiting for the browser…")).toBeTruthy();
  });

  it("copies the open link while signing in without starting again", async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const actions = actionsFor(status({ state: "signing_in", signInUrl: LINK }));
    await renderCard(actions);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Copy sign-in link" }));
    await act(async () => {});
    expect(actions.signIn).not.toHaveBeenCalled();
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(screen.getByText("Link copied")).toBeTruthy();
  });

  it("offers no copy button while signing in without a link", async () => {
    await renderCard(actionsFor(status({ state: "signing_in" })));
    expect(screen.queryByRole("button", { name: "Copy sign-in link" })).toBeNull();
  });

  it("reports a failed copy", async () => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn(async () => Promise.reject(new Error("denied"))) },
      configurable: true
    });
    await renderCard(actionsFor(status({ state: "signing_in", signInUrl: LINK })));
    fireEvent.click(screen.getByRole("button", { name: "Copy sign-in link" }));
    await act(async () => {});
    expect(screen.getByRole("alert").textContent).toContain("Could not copy the link");
    expect(screen.queryByText("Link copied")).toBeNull();
  });

  it("shows a failed status read and keeps the notice", async () => {
    const actions = actionsFor(status({}));
    vi.mocked(actions.status).mockRejectedValue(new Error("runtime offline"));
    await renderCard(actions);
    expect(screen.getByRole("alert").textContent).toContain("runtime offline");
  });
});
