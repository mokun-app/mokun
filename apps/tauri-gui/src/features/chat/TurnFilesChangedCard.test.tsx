// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { changesDiscarded, fileUndone } from "../../application/changes-review.js";
import { TurnFilesChangedCard } from "./TurnFilesChangedCard.js";

const summary = {
  files: [
    { path: "src/a.ts", displayName: "a.ts", additions: 3, deletions: 1 },
    { path: "src/b.ts", displayName: "b.ts", additions: 1, deletions: 0 }
  ],
  totalAdditions: 4,
  totalDeletions: 1
};

describe("TurnFilesChangedCard", () => {
  it("hands its changes to the review, from the header and from a file", () => {
    const onReview = vi.fn();
    const hydrationSources = [
      { messageId: "t1", toolName: "workspace_edit", pathHint: "src/a.ts" }
    ];
    render(
      <TurnFilesChangedCard
        mode="light"
        summary={summary}
        checkpointRunId="run-card"
        onReview={onReview}
        hydrationSources={hydrationSources}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Review file changes" }));
    const review = { files: summary.files, checkpointRunId: "run-card", hydrationSources };
    expect(onReview).toHaveBeenLastCalledWith({ ...review, focus: null });
    fireEvent.click(screen.getByRole("button", { name: /b\.ts/ }));
    expect(onReview).toHaveBeenLastCalledWith({ ...review, focus: "src/b.ts" });
  });

  it("counts a file undone in the review", () => {
    render(
      <TurnFilesChangedCard
        mode="light"
        summary={summary}
        checkpointRunId="run-undone"
        onReview={vi.fn()}
      />
    );
    expect(screen.getByText("2 files changed")).toBeDefined();
    act(() => fileUndone("run-undone", "src/a.ts", true));
    expect(screen.getByText("1 file changed · 1 undone")).toBeDefined();
  });

  it("asks again after a discard and drops the file that is gone", async () => {
    let discarded: string[] = [];
    render(
      <TurnFilesChangedCard
        mode="light"
        summary={summary}
        checkpointRunId="run-discarded"
        undoneFiles={async () => ({ paths: [], discarded, stashed: [] })}
        onReview={vi.fn()}
      />
    );
    expect(screen.getByText("2 files changed")).toBeDefined();
    discarded = ["src/b.ts"];
    act(() => changesDiscarded());
    expect(await screen.findByText("1 file changed · 1 undone")).toBeDefined();
  });
});
