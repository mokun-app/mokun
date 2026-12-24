// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  changedFilesMessage,
  useChangedFilesPrompt,
  type AskAboutChangedFiles
} from "./use-changed-files-prompt.js";

let ask: AskAboutChangedFiles;
function Host() {
  const prompt = useChangedFilesPrompt("light");
  ask = prompt.ask;
  return <>{prompt.dialog}</>;
}

function asking(files: string[], offerKeep: boolean) {
  render(<Host />);
  let answer: ReturnType<AskAboutChangedFiles> = Promise.resolve(null);
  act(() => {
    answer = ask(files, offerKeep);
  });
  return answer;
}

describe("useChangedFilesPrompt", () => {
  it.each([
    ["Keep changes", "keep"],
    ["Overwrite", "overwrite"],
    ["Cancel", null]
  ])("resolves %s and closes", async (label, expected) => {
    const answer = asking(["plan.txt"], true);
    expect(screen.getByText(/plan\.txt/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: label }));
    expect(await answer).toBe(expected);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("offers no keep where sparing the file would be the same as Cancel", () => {
    void asking(["plan.txt"], false);
    expect(screen.queryByRole("button", { name: "Keep changes" })).toBeNull();
  });

  it("names a few files and counts the rest", () => {
    const lines = changedFilesMessage(["a", "b", "c", "d", "e", "f", "g", "h"]).split("\n");
    expect(lines.slice(-2)).toEqual(["f", "and 2 more"]);
  });
});
