import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { projectIpcResultForTier } from "../../ipc/companion-projection.js";
import { localizeActionResult } from "../../ipc/localized-state.js";
import { DISPLAY_LOCALES } from "../../utils/display-locale.js";
import { withAgentsStatusText, withAgentWireText } from "./agent-wire-text.js";
import { DIAGNOSTIC_CODES, diagnosticText, runReasonText } from "./diagnostic-text.js";
import { evaluatePreflight } from "./preflight.js";

const contract = JSON.parse(
  readFileSync(
    new URL("../../../../../contracts/agent-preflight-codes.json", import.meta.url),
    "utf8"
  )
) as { codes: string[] };

const folder = { code: "folder_missing", subject: "/srv/invented/inbox" };

describe("diagnostic sentences", () => {
  it("words and produces every code a client branches on", () => {
    expect(DIAGNOSTIC_CODES).toEqual(expect.arrayContaining(contract.codes));
    const produced = evaluatePreflight({
      needsTrust: "ledger-box",
      mcpServers: [],
      mcpConnected: [],
      folders: []
    }).map((problem) => problem.code);
    expect(produced).toEqual(contract.codes);
  });

  it("word every code in every language, with no placeholder left", () => {
    for (const locale of DISPLAY_LOCALES) {
      for (const code of DIAGNOSTIC_CODES) {
        const { text, textShort } = diagnosticText(code, "Ledger Box", locale);
        expect(text, `${locale} ${code}`).not.toMatch(/\{\w+\}/);
        expect(textShort, `${locale} ${code}`).not.toMatch(/\{\w+\}/);
        expect(text).not.toBe(diagnosticText("nothing_known", "", locale).text);
      }
    }
  });

  it("leaves a path or command out of the short form only", () => {
    for (const code of ["folder_missing", "folder_unreadable", "script_not_granted"]) {
      const { text, textShort } = diagnosticText(code, "/srv/invented/inbox");
      expect(text).toContain("/srv/invented/inbox");
      expect(textShort).not.toContain("invented");
    }
    expect(diagnosticText("mcp_not_connected", "Ledger Box").textShort).toBe(
      "Ledger Box is not connected."
    );
    expect(diagnosticText("model_unreachable", "").text).toBe("The model cannot be reached.");
  });

  it("tells a phone to act on the computer where only the computer can", () => {
    const host = process.platform === "darwin" ? "Mac" : "PC";
    expect(diagnosticText("needs_trust", "ledger-box")).toEqual({
      text: "You have not trusted this automation yet. Review it and trust it so it can run.",
      textShort: `Open the automation on your ${host} and trust it first.`
    });
    expect(diagnosticText("script_not_granted", "make report").textShort).toBe(
      `Its command is not allowed when unattended. Allow it on your ${host}.`
    );
  });

  it("gives a phone that sentence on every surface, in any language", () => {
    const trust = { code: "needs_trust", subject: "ledger-box" };
    for (const locale of DISPLAY_LOCALES) {
      const phone = diagnosticText(trust.code, "", locale).text;
      expect(phone).not.toBe(diagnosticText(trust.code, trust.subject, locale).text);
      const read = (method: string, result: object): any => {
        const listed = withAgentWireText(method, result, "en");
        const projected = projectIpcResultForTier(method, "companion", listed);
        return localizeActionResult(method, projected, locale);
      };
      const run = read("runAgent", { success: false, blocked: { problems: [trust] } });
      expect(run.blocked.problems[0].text).toBe(phone);
      const inbox = read("listAgentInbox", {
        runs: [{ status: "blocked", problems: [trust] }]
      });
      expect(inbox.runs[0].reasonText).toBe(phone);
      const status = projectIpcResultForTier(
        "getAgentsStatus",
        "companion",
        withAgentsStatusText(
          { agents: [{ diagnostics: [trust], pending: [{ reason: "needs_trust:ledger-box" }] }] },
          locale
        )
      ) as any;
      expect(status.agents[0].diagnostics[0].text).toBe(phone);
      expect(status.agents[0].pending[0].reasonText).toBe(phone);
    }
  });

  it("words run reasons like the Results list", () => {
    expect(runReasonText({ reason: "missed" })?.text).toBe(
      "Skipped: Mokun was not running when it was due."
    );
    expect(runReasonText({ reason: "agent_busy" })?.text).toBe(
      "Skipped: the previous run was still going."
    );
    expect(runReasonText({ reason: "missed:lane_busy" })?.text).toBe(
      "Missed: Another run is using the same model."
    );
    expect(runReasonText({ deliveryError: "disk full" })?.text).toBe(
      "The answer could not be saved as a file: disk full"
    );
    expect(runReasonText({ reason: "The tool gave up" })).toEqual({ text: "The tool gave up" });
    expect(runReasonText({ reason: "something_new" })?.text).toBe(
      "Mokun cannot start this automation right now."
    );
    expect(runReasonText({ reason: "paused" })).toBeUndefined();
  });

  it("puts the sentences on agent rows in the caller's language", () => {
    const status = withAgentsStatusText(
      {
        agents: [
          {
            diagnostics: [folder],
            didNotRun: { ...folder, at: 1 },
            pending: [{ reason: "agent_busy" }]
          }
        ]
      },
      "de"
    );
    const [row] = status.agents as Array<Record<string, any>>;
    expect(row!.diagnostics[0].text).toBe("Den Ordner /srv/invented/inbox gibt es nicht.");
    expect(row!.didNotRun.text).toBe(row!.diagnostics[0].text);
    expect(row!.pending[0].reasonText).toBe("Der vorherige Lauf ist noch aktiv.");
  });

  it("keeps a phone's copy free of paths, in any language", () => {
    const listed = withAgentWireText(
      "listAgentInbox",
      {
        runs: [
          { sessionId: "a", status: "blocked", problems: [folder] },
          { sessionId: "b", status: "skipped", reason: "missed:folder_missing:/srv/invented/in" },
          { sessionId: "c", status: "completed", deliveryError: "no /srv/invented/out.md" },
          { sessionId: "d", status: "failed", reason: "cannot read /srv/invented/x" }
        ]
      },
      "en"
    );
    const projected = projectIpcResultForTier("listAgentInbox", "companion", listed);
    for (const locale of ["en", "ja"] as const) {
      const out = localizeActionResult("listAgentInbox", projected, locale) as {
        runs: Array<Record<string, any>>;
      };
      expect(JSON.stringify(out)).not.toContain("invented");
      expect(out.runs[0]!.reasonText).toBe(diagnosticText(folder.code, "", locale).text);
      expect(out.runs[1]!.reasonText).toContain(diagnosticText(folder.code, "", locale).text);
      expect(out.runs[2]!.reasonText).toBe(
        runReasonText({ reasonKey: "delivery_failed" }, locale)?.text
      );
      expect(out.runs[3]!.reasonText).toBeUndefined();
    }
  });
});
