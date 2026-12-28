import { describe, expect, it } from "vitest";

import { defaultSettings } from "../../settings/default-settings.js";
import { reviewAllowedCommands } from "./shell-allowlist-review.js";

const cleanupOf = (prefix: string, rest: string[] = []) =>
  reviewAllowedCommands([...rest, prefix]).find((entry) => entry.prefix === prefix)?.cleanup;

describe("the review of the shell allowlist", () => {
  it("tells the shipped prefixes from the user's own", () => {
    expect(reviewAllowedCommands(["ls", "npm test"])).toEqual([
      { prefix: "ls", origin: "shipped" },
      { prefix: "npm test", origin: "user" }
    ]);
  });

  it.each([
    "<!DOCTYPE",
    "</section>",
    '{"task":"build","wait":5}',
    '[{"id":1}]',
    "}",
    "&& npm test",
    "python3 - <<'PY'",
    "echo $(whoami)",
    "npm run build > build.log"
  ])("names %j as covering nothing", (prefix) => {
    expect(cleanupOf(prefix)).toBe("unusable");
  });

  it.each([
    "npm run build",
    "[ -f package.json ] && npm test",
    "[[ -d src ]] && ls src",
    '"/Applications/Sample Tool/run" --check',
    "FOO=1 npm test",
    "/opt/sample/bin/deploy --device 0000",
    "./scripts/check.sh"
  ])("leaves %j alone", (prefix) => {
    expect(cleanupOf(prefix)).toBeUndefined();
  });

  it("names a prefix another one of the user's own already allows, never the wider one", () => {
    expect(cleanupOf("npm run build", ["npm run"])).toBe("covered");
    expect(cleanupOf("npm run", ["npm run build"])).toBeUndefined();
    expect(cleanupOf("npm test && make lint", ["npm test", "make lint"])).toBe("covered");
    expect(cleanupOf("npmx", ["npm"])).toBeUndefined();
    expect(cleanupOf("git push", ["git"])).toBeUndefined();
  });

  it("names the one prefix that makes another needless, also from a wider list", () => {
    expect(reviewAllowedCommands(["npm run build"], ["npm run"])).toEqual([
      { prefix: "npm run build", origin: "user", cleanup: "covered", coveredBy: "npm run" }
    ]);
    expect(reviewAllowedCommands(["npm test && make lint", "npm test", "make lint"])[0]).toEqual({
      prefix: "npm test && make lint",
      origin: "user",
      cleanup: "covered"
    });
  });

  it("does not count a prefix as covered by one that covers nothing", () => {
    const listed = ["echo $(whoami)", "echo $(whoami) twice"];
    expect(reviewAllowedCommands(listed).map((entry) => entry.cleanup)).toEqual([
      "unusable",
      "unusable"
    ]);
  });

  it("suggests nothing about the shipped list", () => {
    expect(
      reviewAllowedCommands(defaultSettings.allowedCommands).every((entry) => !entry.cleanup)
    ).toBe(true);
  });
});
