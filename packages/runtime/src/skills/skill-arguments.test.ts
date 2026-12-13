import { describe, expect, it } from "vitest";

import {
  formatSkillArgumentBinding,
  skillBodyUsesArgumentPlaceholders,
  splitSkillArguments
} from "./skill-arguments.js";

describe("splitSkillArguments", () => {
  it("splits shell-style with quotes and escapes", () => {
    expect(splitSkillArguments(`api "staging eu" 'a b' c\\ d ""`)).toEqual([
      "api",
      "staging eu",
      "a b",
      "c d",
      ""
    ]);
    expect(splitSkillArguments("   ")).toEqual([]);
  });
});

describe("skillBodyUsesArgumentPlaceholders", () => {
  it("counts $N only when the skill opts into arguments", () => {
    const awk = "Run `awk '{print $1}'`.";
    expect(skillBodyUsesArgumentPlaceholders(awk)).toBe(false);
    expect(skillBodyUsesArgumentPlaceholders("Review #$0", { argumentHint: "[pr]" })).toBe(true);
    expect(skillBodyUsesArgumentPlaceholders("First: $ARGUMENTS[0]")).toBe(true);
    expect(skillBodyUsesArgumentPlaceholders("Plain body", { argumentHint: "[x]" })).toBe(false);
  });
});

describe("formatSkillArgumentBinding", () => {
  it("binds $ARGUMENTS verbatim and 0-based positions", () => {
    expect(
      formatSkillArgumentBinding("deploy", "Deploy $0 to $1", ` api "eu west" `, {
        argumentHint: "[service] [env]"
      })
    ).toBe(
      '[SKILL ARGUMENTS]\nSkill deploy invoked with arguments: $ARGUMENTS = «api "eu west"»; $0 = «api»; $1 = «eu west» — ' +
        "read the skill's placeholders with these values ($N = $ARGUMENTS[N], 0-based; any other position is empty)."
    );
  });

  it("states an empty binding for a placeholder skill invoked without arguments", () => {
    expect(formatSkillArgumentBinding("fix", "Fix #$ARGUMENTS", "")).toContain(
      "$ARGUMENTS = «» — "
    );
  });

  it("emits nothing when the body has no placeholders", () => {
    expect(formatSkillArgumentBinding("plain", "Plain body", "ignored")).toBeUndefined();
    expect(formatSkillArgumentBinding("awk", "awk '{print $1}'", "x")).toBeUndefined();
  });

  it("keeps user text literal", () => {
    expect(formatSkillArgumentBinding("say", "Say $ARGUMENTS", "cost $5 and $&")).toContain(
      "$ARGUMENTS = «cost $5 and $&»; $0 = «cost»; $1 = «$5»"
    );
  });
});
