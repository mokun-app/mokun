import { describe, expect, it } from "vitest";
import {
  buildModelRows,
  initialModelTab,
  pauseForCredential,
  type ModelRowsInput
} from "./provider-model-rows.js";

function input(patch: Partial<ModelRowsInput> = {}): ModelRowsInput {
  return {
    providerId: "openrouter",
    catalog: ["a", "b", "c", "glm-flash"],
    checked: [
      { provider: "openrouter", model: "glm-flash", label: "GLM Flash" },
      { provider: "lmstudio", model: "a" }
    ],
    choices: [
      {
        provider: "openrouter",
        providerLabel: "OpenRouter",
        model: "glm-flash",
        contextTokens: 200_000
      }
    ],
    live: { provider: "lmstudio", model: "a" },
    tab: "all",
    query: "",
    ...patch
  };
}

describe("buildModelRows", () => {
  it("lists checked models first, then the rest of the provider's list", () => {
    const { rows, total, checkedCount } = buildModelRows(input());
    expect(rows.map((row) => row.model)).toEqual(["glm-flash", "a", "b", "c"]);
    expect(rows[0]?.entry?.label).toBe("GLM Flash");
    expect(rows[0]?.contextTokens).toBe(200_000);
    expect(total).toBe(4);
    expect(checkedCount).toBe(1);
  });

  it("keeps a checked model the provider no longer lists", () => {
    const { rows } = buildModelRows(input({ catalog: ["b"] }));
    expect(rows.map((row) => row.model)).toEqual(["glm-flash", "b"]);
  });

  it("keeps a short list whole: it has no tabs to leave the checked models with", () => {
    const { rows } = buildModelRows(input({ tab: "menu" }));
    expect(rows.map((row) => row.model)).toEqual(["glm-flash", "a", "b", "c"]);
  });

  it("narrows by tab and by search over id and name", () => {
    const long = ["a", "b", "c", "d", "e", "f", "g", "h", "glm-flash"];
    expect(buildModelRows(input({ catalog: long, tab: "menu" })).rows).toHaveLength(1);
    expect(buildModelRows(input({ query: "GLM" })).rows.map((row) => row.model)).toEqual([
      "glm-flash"
    ]);
    expect(buildModelRows(input({ query: "zzz" })).rows).toEqual([]);
  });

  it("marks the model chats run on only inside its own provider", () => {
    const rows = buildModelRows(input({ live: { provider: "openrouter", model: "b" } })).rows;
    expect(rows.find((row) => row.live)?.model).toBe("b");
  });

  it("carries the paused state of a checked model and offers filters past eight models", () => {
    const paused = buildModelRows(
      input({
        choices: [
          {
            provider: "openrouter",
            providerLabel: "OpenRouter",
            model: "glm-flash",
            paused: "needsKey"
          }
        ]
      })
    );
    expect(paused.rows[0]?.paused).toBe("needsKey");
    expect(paused.filterable).toBe(false);
    const many = buildModelRows(
      input({ catalog: Array.from({ length: 12 }, (_, index) => `m${index}`) })
    );
    expect(many.filterable).toBe(true);
  });
});

describe("initialModelTab", () => {
  it("opens on the chat menu once something is checked", () => {
    expect(initialModelTab(2)).toBe("menu");
    expect(initialModelTab(0)).toBe("all");
  });
});

describe("paused models", () => {
  it("falls back to the credential's pause when the runtime sent none", () => {
    const rows = buildModelRows(
      input({ choices: null, fallbackPause: pauseForCredential("rejected") })
    );
    expect(rows.rows[0]?.paused).toBe("keyRejected");
    expect(rows.rows[1]?.paused).toBeUndefined();
    expect(rows.pausedCount).toBe(1);
  });

  it("pauses only for a credential that does not work", () => {
    expect(pauseForCredential("ok")).toBeUndefined();
    expect(pauseForCredential("notRequired")).toBeUndefined();
    expect(pauseForCredential("expired")).toBe("signInExpired");
    expect(pauseForCredential("missing")).toBe("needsKey");
  });
});
