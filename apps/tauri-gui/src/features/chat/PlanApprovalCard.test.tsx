// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { isLatestPlanApproval, PlanApprovalCard } from "./PlanApprovalCard.js";

describe("PlanApprovalCard", () => {
  it("approves through the runtime port and composes nothing itself", async () => {
    const onResolve = vi.fn(async () => ({ success: true }));
    render(<PlanApprovalCard mode="light" plan={{ id: "plan-1" }} onResolve={onResolve} />);
    fireEvent.click(screen.getByTestId("plan-approve"));
    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith({ messageId: "plan-1", decision: "approve" })
    );
  });

  it("sends feedback only when the text is non-empty", async () => {
    const onResolve = vi.fn(async () => ({ success: true }));
    render(<PlanApprovalCard mode="light" plan={{ id: "plan-1" }} onResolve={onResolve} />);
    const send = screen.getByTestId("plan-request-changes");
    expect(send).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByTestId("plan-feedback"), {
      target: { value: "  Add a rollback step.  " }
    });
    expect(send).toHaveProperty("disabled", false);
    fireEvent.click(send);
    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith({
        messageId: "plan-1",
        decision: "request_changes",
        feedback: "Add a rollback step."
      })
    );
  });

  it("reports a failed decision without leaving the card", async () => {
    const onResolve = vi.fn(async () => ({ success: false, reason: "not in plan mode" }));
    render(<PlanApprovalCard mode="light" plan={{ id: "plan-1" }} onResolve={onResolve} />);
    fireEvent.click(screen.getByTestId("plan-approve"));
    expect((await screen.findByRole("alert")).textContent).toContain("not in plan mode");
    expect(screen.getByTestId("plan-approve")).toBeDefined();
  });

  it("approves on Enter while focus is outside the feedback field", () => {
    const onResolve = vi.fn(async () => ({ success: true }));
    render(<PlanApprovalCard mode="light" plan={{ id: "plan-1" }} onResolve={onResolve} />);
    fireEvent.keyDown(window, { key: "Enter" });
    expect(onResolve).toHaveBeenCalledWith({ messageId: "plan-1", decision: "approve" });
  });
});

describe("the steps of a plan", () => {
  const steps = ["Extend the table", "Draw it"].map((title, index) => ({ id: `s${index}`, title }));

  it("are all approved unless one is unticked, and never none", async () => {
    const onResolve = vi.fn(async () => ({ success: true }));
    render(
      <PlanApprovalCard mode="light" plan={{ id: "p", planSteps: steps }} onResolve={onResolve} />
    );
    expect(screen.getByRole("button", { name: "Approve plan" })).toBeDefined();
    fireEvent.click(screen.getByRole("checkbox", { name: "Draw it" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Extend the table" }));
    expect(screen.getByTestId("plan-approve")).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("checkbox", { name: "Extend the table" }));
    fireEvent.click(screen.getByRole("button", { name: "Approve 1 of 2 steps" }));
    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith({
        messageId: "p",
        decision: "approve",
        leaveOut: ["s1"]
      })
    );
  });
});

describe("isLatestPlanApproval", () => {
  const messages = [
    { id: "a", planApproval: true as const },
    { id: "b" },
    { id: "c", planApproval: true as const }
  ];

  it("offers the card on the newest marked turn only", () => {
    expect(isLatestPlanApproval(messages, messages[2]!)).toBe(true);
    expect(isLatestPlanApproval(messages, messages[0]!)).toBe(false);
  });

  it("never offers it on an unmarked turn", () => {
    expect(isLatestPlanApproval(messages, messages[1]!)).toBe(false);
  });
});
