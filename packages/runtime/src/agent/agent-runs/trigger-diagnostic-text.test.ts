import { describe, expect, it } from "vitest";
import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import { withAgentsStatusText, withAgentWireText } from "./agent-wire-text.js";
import { runRefused, type AgentRunErrorCode } from "./run-refusal.js";
import { triggerProblemText, type TriggerProblemCode } from "./trigger-diagnostic-text.js";
import { renderStepPhrase } from "../../display-catalog/step-phrases.js";

const CODES: readonly TriggerProblemCode[] = [
  "folder_missing",
  "folder_unwatchable",
  "watch_stopped",
  "folder_not_absolute",
  "folder_too_broad",
  "folder_system_folder",
  "folder_outside_home",
  "folder_hidden_folder"
];
const RUN_CODES: readonly AgentRunErrorCode[] = [
  "attachment_gone",
  "script_attachments",
  "script_dry_run",
  "wrong_runtime"
];
const problem = (code: TriggerProblemCode) => ({ code, subject: "/w/Inbox", detail: "EMFILE" });

describe("trigger diagnostics and run refusals in words", () => {
  it.each(DISPLAY_LOCALES)("words every trigger code and run refusal in %s", (locale) => {
    for (const code of CODES) {
      const text = triggerProblemText(problem(code), locale);
      expect(text).toContain("/w/Inbox");
      expect(text).not.toContain("{");
      if (locale !== "en") expect(text).not.toBe(triggerProblemText(problem(code), "en"));
    }
    expect(triggerProblemText(problem("folder_unwatchable"), locale)).toContain("EMFILE");
    for (const code of RUN_CODES) {
      const refused = runRefused(code);
      const text = renderStepPhrase(locale, refused.displayPhrases.error);
      expect(text).toBeTruthy();
      if (locale !== "en") expect(text).not.toBe(refused.error);
    }
  });

  it("rewords a diagnostic on the status, and leaves a redacted one empty", () => {
    const status = {
      agents: [],
      triggerDiagnostics: [
        { ...problem("watch_stopped"), message: triggerProblemText(problem("watch_stopped")) },
        { code: "folder_missing", message: "" }
      ]
    };
    expect(withAgentsStatusText(status, "de").triggerDiagnostics.map((d) => d.message)).toEqual([
      "Mokun beobachtet den Ordner /w/Inbox nicht mehr.",
      ""
    ]);
  });

  it("gives a start that did not happen one line from its problems", () => {
    const answer = {
      success: false,
      error: "The previous run is still going.",
      blocked: { problems: [{ code: "agent_busy", subject: "intake" }] }
    };
    expect(withAgentWireText("runAgent", answer, "de")).toMatchObject({
      error: "Der vorherige Lauf ist noch aktiv."
    });
  });
});
