import { describe, expect, it } from "vitest";

import { callsCarry } from "./own-comments.js";

const BODY = "Can't find a source for it.\n\nSince when does the rate of 5 € apply?";

function called(args: Record<string, unknown>) {
  return [
    { toolCalls: [{ function: { arguments: JSON.stringify(args) } }] },
    { toolCalls: undefined }
  ];
}

describe("callsCarry", () => {
  it("knows a comment the chat posted, however the command quoted it", () => {
    const quoted = BODY.replace("'", "'\\''");
    const command = `gh api -X POST repos/acme/tiles/pulls/4/comments/7/replies -f body='${quoted}'`;
    expect(callsCarry(called({ command }), BODY)).toBe(true);
    expect(callsCarry(called({ file: { path: "reply.md", content: BODY } }), BODY)).toBe(true);
  });

  it("leaves a comment the chat never wrote, and one without words", () => {
    const messages = called({ command: "gh pr comment 4 --body 'Thanks, done.'" });
    expect(callsCarry(messages, BODY)).toBe(false);
    expect(callsCarry(messages, "👍")).toBe(false);
  });
});
