import { describe, expect, it } from "vitest";
import { INTENT_FIELD, injectIntentField, stripIntentField } from "./intent-field.js";
import type { ProviderToolDefinition } from "../../provider/openai-compatible-gateway.js";

function spec(name: string, parameters?: Record<string, unknown>): ProviderToolDefinition {
  return {
    type: "function",
    function: { name, description: `${name} tool`, ...(parameters ? { parameters } : {}) }
  };
}

describe("injectIntentField", () => {
  it("puts the intent field first, because property order is generation order", () => {
    const [injected] = injectIntentField([
      spec("workspace_read", {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"]
      })
    ]);
    const properties = injected!.function.parameters!.properties as Record<string, unknown>;
    expect(Object.keys(properties)).toEqual([INTENT_FIELD, "path"]);
  });

  it("does not make the intent required — a missing plan must not fail the call", () => {
    const [injected] = injectIntentField([
      spec("workspace_read", {
        type: "object",
        properties: { path: { type: "string" } },
        required: ["path"]
      })
    ]);
    expect(injected!.function.parameters!.required).toEqual(["path"]);
  });

  it("gives a tool without parameters a valid object schema", () => {
    const [injected] = injectIntentField([spec("no_args")]);
    const parameters = injected!.function.parameters!;
    expect(parameters.type).toBe("object");
    expect(Object.keys(parameters.properties as Record<string, unknown>)).toEqual([INTENT_FIELD]);
  });

  it("skips tools whose call needs no explanation", () => {
    const [injected] = injectIntentField([
      spec("update_todo_list", { type: "object", properties: { todos: { type: "array" } } })
    ]);
    const properties = injected!.function.parameters!.properties as Record<string, unknown>;
    expect(properties[INTENT_FIELD]).toBeUndefined();
  });

  it("omits the hint text when the catalog already carries it", () => {
    const [described] = injectIntentField([spec("t", { type: "object", properties: {} })], true);
    const [bare] = injectIntentField([spec("t", { type: "object", properties: {} })], false);
    const describedField = (described!.function.parameters!.properties as Record<string, any>)[
      INTENT_FIELD
    ];
    const bareField = (bare!.function.parameters!.properties as Record<string, any>)[INTENT_FIELD];
    expect(describedField.description).toBeTruthy();
    expect(bareField.description).toBeUndefined();
  });

  it("is idempotent — a second injection does not duplicate or reorder", () => {
    const once = injectIntentField([
      spec("t", { type: "object", properties: { a: { type: "string" } } })
    ]);
    const twice = injectIntentField(once);
    expect(
      Object.keys(twice[0]!.function.parameters!.properties as Record<string, unknown>)
    ).toEqual([INTENT_FIELD, "a"]);
  });
});

describe("stripIntentField", () => {
  it("removes the field so handlers never see it", () => {
    const { args, intent } = stripIntentField({
      [INTENT_FIELD]: "reading the config",
      path: "a.ts"
    });
    expect(args).toEqual({ path: "a.ts" });
    expect(intent).toBe("reading the config");
  });

  it("treats a blank intent as absent", () => {
    const { args, intent } = stripIntentField({ [INTENT_FIELD]: "   ", path: "a.ts" });
    expect(args).toEqual({ path: "a.ts" });
    expect(intent).toBeUndefined();
  });

  it("passes arguments through untouched when no intent was written", () => {
    const input = { path: "a.ts" };
    const { args, intent } = stripIntentField(input);
    expect(args).toBe(input);
    expect(intent).toBeUndefined();
  });
});
