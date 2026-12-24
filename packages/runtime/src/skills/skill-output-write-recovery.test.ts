import { describe, expect, it } from "vitest";
import { adaptLegacyToolOutcome } from "../agent/airlock/compatibility-shim.js";
import { renderModelContent } from "../agent/airlock/outcome-renderer.js";
import { looksLikePolicyBlockContent } from "../tools/tool-result/tool-result-outcome.js";
import {
  appendTmpSkillOutputWriteRecovery,
  isSkillOutputTmpPath,
  looksLikeSubstantialHtmlDeliverable,
  suggestSrcNameFromTmpPath
} from "./skill-output-write-recovery.js";

const PAGE_SNIPPET = `<!DOCTYPE html>
<html><body><main>
${Array.from({ length: 12 }, (_, i) => `<section class="page"><p>Section ${i} content line</p></section>`).join("\n")}
</main></body></html>`;

describe("skill-output-write-recovery", () => {
  it("detects tmp scratch paths", () => {
    expect(isSkillOutputTmpPath("skill_output/tmp/starter.html")).toBe(true);
    expect(isSkillOutputTmpPath("skill_output/report.html")).toBe(false);
  });

  it("detects substantial HTML drafts", () => {
    expect(looksLikeSubstantialHtmlDeliverable(PAGE_SNIPPET)).toBe(true);
    expect(looksLikeSubstantialHtmlDeliverable("<p>hi</p>")).toBe(false);
  });

  it("names the promoted deliverable after the scratch file", () => {
    expect(suggestSrcNameFromTmpPath("skill_output/tmp/starter-report.html")).toBe("report");
    expect(suggestSrcNameFromTmpPath("skill_output/tmp/starter.html")).toBe("deliverable");
  });

  it("declares the scratch write on workspace_create JSON as typed fields", () => {
    const out = appendTmpSkillOutputWriteRecovery(
      "skill_output/tmp/starter.html",
      PAGE_SNIPPET,
      JSON.stringify({ success: true, path: "skill_output/tmp/starter.html" })
    );
    expect(JSON.parse(out)).toMatchObject({
      skill_output_recovery: {
        path: "skill_output/tmp/starter.html",
        target: "skill_output/deliverable.html"
      }
    });
    const text = JSON.stringify(JSON.parse(out));
    expect(text).not.toContain("_src_");
  });

  it("leaves a small scratch note and a non-scratch path untouched", () => {
    const raw = JSON.stringify({ success: true });
    expect(appendTmpSkillOutputWriteRecovery("skill_output/tmp/a.html", "<p>hi</p>", raw)).toBe(
      raw
    );
    expect(appendTmpSkillOutputWriteRecovery("skill_output/r.html", PAGE_SNIPPET, raw)).toBe(raw);
  });

  it("reaches the model as one outcome note the tolerant reader does not mistake for a refusal", () => {
    const raw = appendTmpSkillOutputWriteRecovery(
      "skill_output/tmp/starter-report.html",
      PAGE_SNIPPET,
      JSON.stringify({ success: true, path: "skill_output/tmp/starter-report.html" })
    );
    const outcome = adaptLegacyToolOutcome("workspace_create", {}, raw, []);
    const text = renderModelContent(
      raw,
      outcome,
      { rawArguments: "{}", validationErrors: [], normalizations: [] },
      "compact"
    );
    expect(text).toContain(
      '[TOOL OUTCOME] status=ok note=skill_output_tmp_write path="skill_output/tmp/starter-report.html" target="skill_output/report.html"'
    );
    expect(text).toContain("source path SKILL.md names");
    expect(looksLikePolicyBlockContent(text)).toBe(false);
  });
});
