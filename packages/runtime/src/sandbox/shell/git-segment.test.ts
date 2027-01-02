import { describe, expect, it } from "vitest";

import { publishesSignedIn } from "./git-segment.js";

describe("publishesSignedIn", () => {
  it.each([
    "git -C app push origin main",
    "gh api -X POST repos/o/r/pulls/4/comments/7/replies -f body=Done",
    "gh api --method=PATCH repos/o/r/pulls/4 -f title=Fees",
    "gh api repos/o/r/issues/4/comments -f body=Done",
    "gh api graphql -f query='mutation { resolveReviewThread(input: {}) { clientMutationId } }'",
    "GH_PAGER= gh pr comment 4 --body Done",
    "gh pr merge 4 --squash",
    "glab mr note 4 -m Done"
  ])("%s", (segment) => {
    expect(publishesSignedIn(segment)).toBe(true);
  });

  it.each([
    "git fetch origin",
    "gh pr view 4 --json comments",
    "gh api repos/o/r/pulls/4/comments --jq .[].body",
    "gh api --method GET search/issues -f q=fees",
    "gh api graphql -f query='{ viewer { login } }'",
    "gh pr checks 4 --watch",
    "echo gh pr merge 4"
  ])("not %s", (segment) => {
    expect(publishesSignedIn(segment)).toBe(false);
  });
});
