// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DesignCollectionChip } from "./DesignCollectionChip.js";

const fitted = { left: 0, top: 0, width: 800, height: 600 };

describe("DesignCollectionChip", () => {
  it("counts the elements, asks for them and cancels", async () => {
    const ask = vi.fn(async () => null);
    const cancel = vi.fn();
    render(
      <DesignCollectionChip mode="light" collection={{ count: 3, ask, cancel }} fitted={fitted} />
    );
    expect(screen.getByText("3 elements")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask in chat" }));
    await waitFor(() => expect(ask).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("says one element in the singular, and why an ask was refused", async () => {
    render(
      <DesignCollectionChip
        mode="light"
        collection={{ count: 1, ask: async () => "Not referenced.", cancel: vi.fn() }}
        fitted={fitted}
      />
    );
    expect(screen.getByText("1 element")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ask in chat" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not referenced.");
  });

  it("Escape cancels", () => {
    const cancel = vi.fn();
    render(
      <DesignCollectionChip
        mode="light"
        collection={{ count: 2, ask: async () => null, cancel }}
        fitted={fitted}
      />
    );
    fireEvent.keyDown(screen.getByRole("group"), { key: "Escape" });
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("offers a quick-edit field beside Ask in chat: Enter sends the sentence, Escape clears it first", async () => {
    const quickEdit = vi.fn(async () => null);
    const cancel = vi.fn();
    render(
      <DesignCollectionChip
        mode="light"
        collection={{ count: 2, ask: async () => null, quickEdit, cancel }}
        fitted={fitted}
      />
    );
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
    const field = screen.getByLabelText("What should change here?") as HTMLInputElement;
    fireEvent.keyDown(field, { key: "Enter" });
    expect(quickEdit, "an empty sentence sends nothing").not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "more air" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(field.value).toBe("");
    expect(cancel, "the first Escape only clears the sentence").not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: "more air" } });
    fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(quickEdit).toHaveBeenCalledWith("more air"));
  });

  it("says why a quick edit failed and stays on the sentence", async () => {
    render(
      <DesignCollectionChip
        mode="light"
        collection={{
          count: 2,
          ask: async () => null,
          quickEdit: async () => "Could not send.",
          cancel: vi.fn()
        }}
        fitted={fitted}
      />
    );
    const field = screen.getByLabelText("What should change here?");
    fireEvent.change(field, { target: { value: "x" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect((await screen.findByRole("alert")).textContent).toContain("Could not send.");
    expect(screen.getByLabelText("What should change here?")).toBeTruthy();
  });

  it("has no quick-edit field where the surface offers none", () => {
    render(
      <DesignCollectionChip
        mode="light"
        collection={{ count: 2, ask: async () => null, cancel: vi.fn() }}
        fitted={fitted}
      />
    );
    expect(screen.queryByLabelText("What should change here?")).toBeNull();
  });
});
