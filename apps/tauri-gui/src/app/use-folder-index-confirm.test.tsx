// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FOLDER_INDEX_PLAN_WIRE } from "../test/fixtures/folder-index.js";
import { FOLDER_INDEX_PLAN_TIMEOUT_MS } from "../domain/folder-index-plan.js";
import { getFolderIndexPlanFromGrant } from "../infrastructure/tauri/desktop-bridge.js";
import { useFolderIndexConfirm, type ConfirmFolderIndex } from "./use-folder-index-confirm.js";

vi.mock("../infrastructure/tauri/desktop-bridge.js", () => ({
  getFolderIndexPlanFromGrant: vi.fn()
}));

const plan = vi.mocked(getFolderIndexPlanFromGrant);

let confirm: ConfirmFolderIndex;

function Host({ connectionId }: { connectionId: string | null }) {
  const model = useFolderIndexConfirm(connectionId, "light");
  confirm = model.confirm;
  return <>{model.dialog}</>;
}

/** Ask for a confirmation; the answer lands in `answers` once the dialog settles. */
function ask(answers: boolean[], name = "Kunden"): void {
  void confirm({ grantId: "g1", purpose: "projectReadOnlyPath", name }).then((answer) =>
    answers.push(answer)
  );
}

beforeEach(() => {
  plan.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useFolderIndexConfirm", () => {
  it("shows the plan and resolves true when the folder is added", async () => {
    plan.mockResolvedValue(FOLDER_INDEX_PLAN_WIRE);
    render(<Host connectionId="c1" />);
    const answers: boolean[] = [];
    await act(async () => ask(answers));

    expect(await screen.findByText("1,638 files · 2.4 GB")).toBeDefined();
    expect(
      screen.getByText("212 files are only in the cloud and are not downloaded.")
    ).toBeDefined();
    expect(plan).toHaveBeenCalledWith("c1", "g1", "projectReadOnlyPath");

    await act(async () => {
      fireEvent.click(screen.getByText("Add and index"));
    });
    expect(answers).toEqual([true]);
    expect(screen.queryByTestId("folder-index-plan")).toBeNull();
  });

  it("resolves false on cancel and on Escape", async () => {
    plan.mockResolvedValue(FOLDER_INDEX_PLAN_WIRE);
    render(<Host connectionId="c1" />);
    const answers: boolean[] = [];
    await act(async () => ask(answers));
    await screen.findByText("1,638 files · 2.4 GB");
    await act(async () => {
      fireEvent.click(screen.getByText("Cancel"));
    });
    expect(answers).toEqual([false]);

    await act(async () => ask(answers));
    await screen.findByText("1,638 files · 2.4 GB");
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    });
    expect(answers).toEqual([false, false]);
  });

  it("fails open: a plan error still lets the folder be added", async () => {
    plan.mockRejectedValue(new Error("offline"));
    render(<Host connectionId="c1" />);
    const answers: boolean[] = [];
    await act(async () => ask(answers));

    expect(await screen.findByText(/could not be measured/)).toBeDefined();
    await act(async () => {
      fireEvent.click(screen.getByText("Add and index"));
    });
    expect(answers).toEqual([true]);
  });

  it("fails open on a slow plan and can be confirmed while it is still measuring", async () => {
    vi.useFakeTimers();
    plan.mockReturnValue(new Promise(() => {}));
    render(<Host connectionId="c1" />);
    const answers: boolean[] = [];
    await act(async () => ask(answers));
    expect(screen.getByText("Measuring the folder…")).toBeDefined();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FOLDER_INDEX_PLAN_TIMEOUT_MS);
    });
    expect(screen.getByText(/could not be measured/)).toBeDefined();
    await act(async () => {
      fireEvent.click(screen.getByText("Add and index"));
    });
    expect(answers).toEqual([true]);
  });

  it("shows the dialog without numbers when there is no connection", async () => {
    render(<Host connectionId={null} />);
    const answers: boolean[] = [];
    await act(async () => ask(answers));
    expect(await screen.findByText(/could not be measured/)).toBeDefined();
    expect(plan).not.toHaveBeenCalled();
  });

  it("cancels the dialog that is still open when a new one is asked for", async () => {
    plan.mockResolvedValue(FOLDER_INDEX_PLAN_WIRE);
    render(<Host connectionId="c1" />);
    const answers: boolean[] = [];
    await act(async () => ask(answers, "Eins"));
    await act(async () => ask(answers, "Zwei"));
    expect(answers).toEqual([false]);
    expect(screen.getByRole("dialog").getAttribute("aria-label")).toBe("Index “Zwei”?");
  });
});
