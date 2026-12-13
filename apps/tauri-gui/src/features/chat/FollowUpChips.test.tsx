// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FollowUpChips, type FollowUpsActions } from "./FollowUpChips.js";

const followUps = { suggestions: ["Zeig mir mehr", "Und am Wochenende?"] };

function actions(send: FollowUpsActions["send"]): FollowUpsActions {
  return { send };
}

describe("FollowUpChips", () => {
  it("renders one chip per suggestion", () => {
    render(
      <FollowUpChips
        mode="light"
        followUps={followUps}
        actions={actions(vi.fn(async () => ({ ok: true, queued: false })))}
      />
    );
    expect(screen.getByRole("group", { name: "Suggested follow-ups" })).toBeTruthy();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(
      followUps.suggestions
    );
  });

  it("sends the chip text through the given send path", async () => {
    const send = vi.fn(async () => ({ ok: true, queued: false }));
    render(<FollowUpChips mode="light" followUps={followUps} actions={actions(send)} />);
    fireEvent.click(screen.getByRole("button", { name: "Und am Wochenende?" }));
    await waitFor(() => expect(send).toHaveBeenCalledWith("Und am Wochenende?"));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("is single-flight while a send is pending", async () => {
    let finish: (value: { ok: boolean; queued: boolean }) => void = () => undefined;
    const send = vi.fn(
      () =>
        new Promise<{ ok: boolean; queued: boolean }>((resolve) => {
          finish = resolve;
        })
    );
    render(<FollowUpChips mode="light" followUps={followUps} actions={actions(send)} />);
    fireEvent.click(screen.getByRole("button", { name: "Zeig mir mehr" }));
    fireEvent.click(screen.getByRole("button", { name: "Und am Wochenende?" }));
    expect(send).toHaveBeenCalledTimes(1);
    finish({ ok: true, queued: false });
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Zeig mir mehr" }) as HTMLButtonElement).disabled
      ).toBe(false)
    );
  });

  it("shows the refusal reason inline", async () => {
    const send = vi.fn(async () => ({ ok: false, queued: false, reason: "Not connected" }));
    render(<FollowUpChips mode="light" followUps={followUps} actions={actions(send)} />);
    fireEvent.click(screen.getByRole("button", { name: "Zeig mir mehr" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Not connected"));
  });

  it("falls back to the generic failure text when the send rejects without a reason", async () => {
    const send = vi.fn(
      () => Promise.reject(undefined) as Promise<{ ok: boolean; queued: boolean }>
    );
    render(<FollowUpChips mode="light" followUps={followUps} actions={actions(send)} />);
    fireEvent.click(screen.getByRole("button", { name: "Zeig mir mehr" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("The message could not be sent.")
    );
  });
});
