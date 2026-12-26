import { writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { parseToolDiagnosticEnvelope } from "../tool-result/tool-diagnostic-envelope.js";
import { applyWorkspacePatch } from "./patch.js";
import { parseWorkspacePatch } from "./patch-parse.js";
import { buildFailurePreview, diagnoseMiss } from "../../utils/replace-diagnosis.js";
import { cascadeReplace } from "../../utils/replacers.js";
import { assertJsonAppendAllowed } from "./structural-validation.js";
import { buildReplaceDiagnosticError } from "./replace-diagnostic-error.js";

const OFFERED = new Set([
  "workspace_edit_anchored",
  "workspace_replace_symbol",
  "workspace_create",
  "edit_document",
  "create_document"
]);

function envelopeOf(error: unknown) {
  return parseToolDiagnosticEnvelope((error as Error).message);
}

describe("diagnoseMiss locators", () => {
  it("lists the lines when the first needle line loosely matches several", () => {
    const content = ["alpha();", "  total += 1;", "beta();", "    total += 1;"].join("\n");
    const miss = diagnoseMiss(content, "total += 1;\nreturn nothing;");
    expect(miss.diagnosis).toMatch(/lines 2, 4\)/);
  });

  it("names the first diverging needle line when only the first line matched", () => {
    const content = ["function pay() {", "\tconst fee = 2;", "\treturn fee;", "}"].join("\n");
    const needle = ["function pay() {", "  const fee = 2;", "  return fee + 1;"].join("\n");
    const miss = diagnoseMiss(content, needle);
    expect(miss.mismatch).toEqual({
      needle_line: 3,
      file_line: 3,
      needle_text: "··return·fee·+·1;",
      file_text: "→return·fee;"
    });
    expect(miss.diagnosis).toContain("diverges at old_string line 3 = file line 3");
  });

  it("names no indent difference when both indents are equal", () => {
    const content = [
      "describe X do",
      "  it 'a' do",
      "    one",
      "  end",
      "  it 'b' do",
      "  end"
    ].join("\n");
    const needle = ["  it 'a' do", "    one", "  end", "  it 'c' do"].join("\n");
    const miss = diagnoseMiss(content, needle);
    expect(miss.diagnosis).toContain("first line matches file line 2");
    expect(miss.diagnosis).toContain("old_string line 4 = file line 5");
    expect(miss.diagnosis).not.toContain("leading whitespace");
  });

  it("gives no preview and no pointer to it when the first line is nowhere in the file", () => {
    const content = "one\ntwo\nthree\nfour";
    expect(buildFailurePreview(content, "missing line\nmore")).toBe("");
    const miss = diagnoseMiss(content, "missing line\nmore");
    expect(miss.diagnosis).not.toMatch(/preview/);
  });

  it("carries the mismatch through the cascade into the envelope evidence", () => {
    const content = ["function pay() {", "\tconst fee = 2;", "}"].join("\n");
    const failed = cascadeReplace(content, "function pay() {\n  const fee = 3;", "x");
    if (failed.ok) throw new Error("expected a miss");
    const env = envelopeOf(
      buildReplaceDiagnosticError({
        relativePath: "pay.ts",
        label: "failed",
        kind: "match_miss",
        diagnosis: failed.diagnosis,
        preview: failed.preview,
        ...(failed.mismatch ? { mismatch: failed.mismatch } : {})
      })
    );
    expect((env?.evidence as { mismatch?: { needle_line: number } }).mismatch?.needle_line).toBe(2);
  });
});

describe("next actions name only offered tools", () => {
  const build = (offered: ReadonlySet<string> | undefined, oldString: string, path = "a.ts") =>
    envelopeOf(
      buildReplaceDiagnosticError({
        relativePath: path,
        label: "failed",
        kind: "match_miss",
        diagnosis: "d",
        preview: "",
        oldString,
        offered
      })
    );
  const bigNeedle = Array.from({ length: 50 }, (_, i) => `line ${i}`).join("\n");

  it("omits symbol and anchored tools when they are not offered", () => {
    const text = JSON.stringify(build(new Set(["workspace_replace"]), bigNeedle));
    expect(text).not.toMatch(/workspace_edit_anchored|replace_block|workspace_replace_symbol/);
    expect(build(new Set(["workspace_replace"]), bigNeedle)?.nextAction).toBe(
      "targeted_workspace_read"
    );
    const small = JSON.stringify(build(new Set(["workspace_replace"]), "x"));
    expect(small).not.toMatch(/workspace_replace_symbol|workspace_create/);
  });

  it("names them when offered", () => {
    expect(JSON.stringify(build(OFFERED, bigNeedle))).toContain("workspace_edit_anchored");
    expect(build(OFFERED, bigNeedle)?.nextAction).toBe("use_anchored_range_edit");
    expect(JSON.stringify(build(OFFERED, "x"))).toContain("workspace_replace_symbol");
  });

  it("names the Office tools in the container refusal only when offered", () => {
    const refusal = (offered?: ReadonlySet<string>) => {
      try {
        assertJsonAppendAllowed("report.docx", "", offered);
      } catch (error) {
        return (error as Error).message;
      }
      return "";
    };
    expect(refusal(OFFERED)).toContain("`edit_document`");
    expect(refusal(OFFERED)).toContain("`create_document`");
    expect(refusal(new Set())).not.toMatch(/edit_document|create_document/);
  });
});

describe("patch failures", () => {
  it("quotes path, patch line and the accepted form for a malformed add line", () => {
    const patch = ["*** Begin Patch", "*** Add File: n.ts", "+ok", "oops", "*** End Patch"].join(
      "\n"
    );
    expect(() => parseWorkspacePatch(patch)).toThrow(
      /add lines must start with \+ \(file n\.ts, patch line 4: "oops"\)\. Expected:/
    );
  });

  it("numbers hunks from 1", () => {
    const patch = ["*** Begin Patch", "*** Update File: n.ts", "@@", "+only", "*** End Patch"].join(
      "\n"
    );
    expect(() => parseWorkspacePatch(patch)).toThrow(/hunk 1, patch line 3/);
  });

  it("lists the valid headers for an unknown operation", () => {
    const patch = ["*** Begin Patch", "*** Rename File: n.ts", "*** End Patch"].join("\n");
    expect(() => parseWorkspacePatch(patch)).toThrow(/\*\*\* Add File: <path>/);
  });

  it("names the path of a duplicate, steers add-on-existing to Update, and suggests a similar file", async () => {
    const root = await makeTempDir("mokun-patch-msg-");
    await writeFile(path.join(root, "config.ts"), "export const a = 1;\n", "utf8");
    const run = (patch: string) =>
      applyWorkspacePatch(patch, { workspaceRoot: root, offered: OFFERED }).then(
        () => "applied",
        (error: Error) => error.message
      );

    expect(
      await run(
        "*** Begin Patch\n*** Delete File: config.ts\n*** Add File: config.ts\n+x\n*** End Patch"
      )
    ).toMatch(/file config\.ts.*Expected: one operation per file/);
    expect(await run("*** Begin Patch\n*** Add File: config.ts\n+x\n*** End Patch")).toMatch(
      /already exists.*Update File: config\.ts/
    );
    expect(
      await run("*** Begin Patch\n*** Update File: confg.ts\n@@\n-a\n+b\n*** End Patch")
    ).toMatch(/did you mean config\.ts/);
  });

  it("fails a missed hunk through the shared envelope with a 1-based failed_hunk", async () => {
    const root = await makeTempDir("mokun-patch-env-");
    await writeFile(path.join(root, "a.ts"), "const a = 1;\nconst b = 2;\n", "utf8");
    const patch = [
      "*** Begin Patch",
      "*** Update File: a.ts",
      "@@",
      "-const a = 1;",
      "+const a = 10;",
      "@@",
      "-const c = 3;",
      "+const c = 30;",
      "*** End Patch"
    ].join("\n");
    const error = await applyWorkspacePatch(patch, { workspaceRoot: root }).catch((e: Error) => e);
    const env = envelopeOf(error);
    expect(env?.class).toBe("match_miss");
    expect(env?.doNotRepeat).toBe(true);
    expect(env?.evidence).toMatchObject({ path: "a.ts", failed_hunk: 2, committed: false });
    expect(env?.message).toContain("hunk 2");
  });
});
