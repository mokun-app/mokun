import { describe, expect, it } from "vitest";
import { HARNESS_PATH_VARIABLES, quoteHarnessPathVariables } from "./skill-shell-path-quoting.js";
import { wrapShellCommandForActiveSkills } from "./skill-shell-cwd.js";

const ROOT = "/Users/example/Library/Application Support/app/Chat Workspace/chats/abc";

describe("quoteHarnessPathVariables", () => {
  it("quotes an unquoted variable and keeps the path tail outside the quotes", () => {
    expect(quoteHarnessPathVariables("mkdir -p $MOKUN_SKILL_OUTPUT/cafe-umsatz")).toBe(
      'mkdir -p "$MOKUN_SKILL_OUTPUT"/cafe-umsatz'
    );
  });

  it("keeps a glob after the variable live", () => {
    expect(quoteHarnessPathVariables("ls ${MOKUN_SKILL_OUTPUT}/*.html")).toBe(
      'ls "${MOKUN_SKILL_OUTPUT}"/*.html'
    );
  });

  it("quotes inside a word that carries a flag prefix and non-ASCII text", () => {
    expect(quoteHarnessPathVariables("echo café && cp --to=$MOKUN_SKILL_ROOT/a.py b")).toBe(
      'echo café && cp --to="$MOKUN_SKILL_ROOT"/a.py b'
    );
  });

  it("quotes the command word and a redirect target", () => {
    expect(quoteHarnessPathVariables("$MOKUN_SKILL_ROOT/run.sh > $MOKUN_SKILL_OUTPUT/log")).toBe(
      '"$MOKUN_SKILL_ROOT"/run.sh > "$MOKUN_SKILL_OUTPUT"/log'
    );
  });

  it("leaves already quoted, single-quoted and unrelated variables alone", () => {
    for (const command of [
      'cp "$MOKUN_SKILL_OUTPUT/a" b',
      "echo '$MOKUN_SKILL_OUTPUT/a'",
      'cat "$MOKUN_SKILL_OUTPUT"/a',
      "echo $HOME/x $MOKUN_SKILL_OUTPUT_OTHER/y",
      "echo $(pwd)/$MOKUN_SKILL_OUTPUT/z",
      "FOO=$MOKUN_SKILL_OUTPUT/a make"
    ]) {
      expect(quoteHarnessPathVariables(command)).toBe(command);
    }
  });

  it("returns text the grammar rejects unchanged", () => {
    const open = "echo 'open $MOKUN_SKILL_OUTPUT";
    expect(quoteHarnessPathVariables(open)).toBe(open);
  });
});

describe("wrapShellCommandForActiveSkills path quoting", () => {
  const skills = [{ id: "deck", sourceDir: "/skills/deck" }];

  it("sends a rewritten skill_output path to the shell as one word", () => {
    const wrap = wrapShellCommandForActiveSkills(
      "mkdir -p skill_output/cafe-umsatz",
      skills,
      ROOT,
      { sessionId: "abc" }
    );
    expect(wrap.command).toBe('mkdir -p "$MOKUN_SKILL_OUTPUT"/cafe-umsatz');
    expect(wrap.envPrefix).toContain(`MOKUN_SKILL_OUTPUT='${ROOT}/skill_output'`);
  });

  it("quotes a variable the model wrote unquoted", () => {
    const wrap = wrapShellCommandForActiveSkills("ls $MOKUN_WORKSPACE_ROOT/uploads", skills, ROOT, {
      sessionId: "abc"
    });
    expect(wrap.command).toBe('ls "$MOKUN_WORKSPACE_ROOT"/uploads');
  });
});

describe("harness path variables", () => {
  it("covers every variable the shell wrapper exports", () => {
    const wrap = wrapShellCommandForActiveSkills(
      "ls",
      [{ id: "deck", sourceDir: "/Users/example/Library/Application Support/app/skills/deck" }],
      ROOT
    );
    const exported = [...(wrap.envPrefix ?? "").matchAll(/export ([A-Z_]+)=/g)].map((m) => m[1]);
    expect(exported.length).toBeGreaterThan(0);
    for (const name of exported) expect(HARNESS_PATH_VARIABLES, name).toContain(name);
  });
});
