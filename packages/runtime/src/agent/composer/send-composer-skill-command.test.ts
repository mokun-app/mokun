import { describe, expect, it } from "vitest";

import { resolveSlashCommand } from "../../skills/slash-handler.js";
import type { Skill } from "../../skills/types.js";
import { resolveComposerSendDisposition } from "../composer-queue.js";
import {
  prepareSkillHooksWhileGenerating,
  resolveTypedSkillCommand
} from "./send-composer-skill-command.js";
import { stripComposerCommand } from "../commands.js";

function skill(id: string, extra: Partial<Skill> = {}): Skill {
  return {
    id,
    name: id,
    description: `${id} skill`,
    content: "Review $ARGUMENTS",
    assetFiles: [],
    ...extra
  } as Skill;
}

function resolve(input: string, skills: Skill[]) {
  return resolveTypedSkillCommand(input, resolveSlashCommand(input, skills));
}

describe("resolveTypedSkillCommand", () => {
  it("takes $ARGUMENTS from the slash resolution for a plugin id", () => {
    const typed = resolve("/p:review fix the parser", [skill("p:review")]);
    expect(typed?.hint.id).toBe("p:review");
    expect(typed?.hint.skillId).toBe("p:review");
    expect(typed?.arguments).toBe("fix the parser");
  });

  it("keeps arguments clean for a plugin skill typed by its bare name", () => {
    const typed = resolve("/review src/a.ts", [skill("p:review")]);
    expect(typed?.hint.id).toBe("review");
    expect(typed?.arguments).toBe("src/a.ts");
  });

  it("keeps arguments clean for a slash_command alias and a legacy dotted id", () => {
    const alias = resolve("/rv 42", [skill("code-review", { slashCommand: "/rv" })]);
    expect(alias?.hint.skillId).toBe("code-review");
    expect(alias?.arguments).toBe("42");

    const legacy = resolve("/my.skill do it", [skill("my-skill", { legacyIds: ["my.skill"] })]);
    expect(legacy?.hint.id).toBe("my.skill");
    expect(legacy?.arguments).toBe("do it");
  });

  it("accepts a marketplace-qualified plugin id", () => {
    const typed = resolve("/tools@mp2:lint src", [skill("tools@mp:lint"), skill("tools@mp2:lint")]);
    expect(typed?.hint.skillId).toBe("tools@mp2:lint");
    expect(typed?.arguments).toBe("src");
  });

  it("regression: the old id-strip leaked the command into $ARGUMENTS", () => {
    const hint = { id: "p-review", source: "skill" as const };
    expect(stripComposerCommand("/p:review x", hint)).toBe("/p:review x");
    expect(resolve("/p:review x", [skill("p:review")])?.arguments).toBe("x");
  });

  it("empty arguments when the command stands alone; undefined when unmatched", () => {
    expect(resolve("/p:review", [skill("p:review")])?.arguments).toBe("");
    expect(resolve("/nope x", [skill("p:review")])).toBeUndefined();
    expect(resolveTypedSkillCommand("/x", undefined)).toBeUndefined();
  });
});

describe("prepareSkillHooksWhileGenerating", () => {
  function fakeStore() {
    const state = { generating: false, isPaused: true, isLoading: false };
    return {
      state,
      setState: (update: (prev: typeof state) => typeof state) =>
        Object.assign(state, update(state)),
      setLoading: (loading: boolean) => {
        state.isLoading = loading;
      }
    };
  }

  it("is generating while the consent question is open, so a second send queues", async () => {
    const store = fakeStore();
    let seenWhileAsking: string | undefined;
    await prepareSkillHooksWhileGenerating(store as never, async () => {
      seenWhileAsking = resolveComposerSendDisposition(store.state.generating);
      expect(store.state.isLoading).toBe(true);
    });
    expect(seenWhileAsking).toBe("enqueue");
    expect(store.state.generating).toBe(true); // the run proper continues from here
  });

  it("clears the mark when consent fails, then rethrows", async () => {
    const store = fakeStore();
    await expect(
      prepareSkillHooksWhileGenerating(store as never, async () => {
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");
    expect(store.state).toMatchObject({ generating: false, isLoading: false });
  });
});
