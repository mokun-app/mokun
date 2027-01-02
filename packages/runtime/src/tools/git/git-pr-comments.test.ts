import { beforeEach, describe, expect, it, vi } from "vitest";

import { withoutOwnComments } from "./git-pr-comments.js";
import { ghExecFile } from "./git-pr-tools.js";

vi.mock("./git-pr-tools.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./git-pr-tools.js")>()),
  ghExecFile: vi.fn()
}));

const comment = (author: string, body: string) => ({
  id: `line:${author}:${body}`,
  author,
  body,
  at: "2026-03-02T09:00:00Z"
});
const REPLY = "Since when does the rate apply?";

describe("withoutOwnComments", () => {
  beforeEach(() => {
    vi.mocked(ghExecFile).mockReset();
    vi.mocked(ghExecFile).mockResolvedValue({ stdout: '{"login":"sam-example"}', stderr: "" });
  });

  it("drops only what the chat wrote under the signed-in account", async () => {
    const own = comment("sam-example", REPLY);
    const asked = comment("sam-example", "Please name the rate.");
    const echoed = comment("kim-example", REPLY);
    expect(
      await withoutOwnComments("/work/tiles", [own, asked, echoed], (body) => body === REPLY)
    ).toEqual([asked, echoed]);
  });

  it("asks GitHub nothing while the chat wrote none of them, and keeps them when it is silent", async () => {
    const comments = [comment("sam-example", REPLY)];
    expect(await withoutOwnComments("/work/tiles", comments, () => false)).toEqual(comments);
    expect(ghExecFile).not.toHaveBeenCalled();
    vi.mocked(ghExecFile).mockRejectedValue(new Error("offline"));
    expect(await withoutOwnComments("/work/tiles", comments, () => true)).toEqual(comments);
  });
});
