import { describe, expect, it } from "vitest";

import { EvidenceLedger } from "./evidence/evidence-ledger.js";
import {
  acquisitionChecksAlreadyPassed,
  buildFileAcquisitionPlaybook,
  shouldInjectFileAcquisitionPlaybook,
  sniffFileAcquisitionIntent
} from "./file-acquisition-playbook.js";

function appendPass(ledger: EvidenceLedger, checkId: string): void {
  ledger.append({
    checkId,
    checkVersion: "1",
    subject: ["assets/pack.zip"],
    outcome: "pass",
    summary: "ok",
    identity: {
      subjectHashes: { "assets/pack.zip": "hash" },
      checkArgsHash: "args",
      epoch: "workspace"
    }
  });
}

describe("file-acquisition playbook (I14)", () => {
  it("reads asset file names, in any language, and no site or data format", () => {
    expect(sniffFileAcquisitionIntent({ userMessage: "unpack pack.zip and use it" })).toBe(true);
    expect(sniffFileAcquisitionIntent({ userMessage: "assets.zip を展開して使って" })).toBe(true);
    expect(sniffFileAcquisitionIntent({ userMessage: "polish the layout" })).toBe(false);
    expect(sniffFileAcquisitionIntent({ userMessage: "get it from example.itch.io" })).toBe(false);
    expect(
      sniffFileAcquisitionIntent({ userMessage: "nimm die Schriften von example.com/org/releases" })
    ).toBe(false);
    expect(sniffFileAcquisitionIntent({ userMessage: "summarize data.csv" })).toBe(false);
  });

  it("names only the tools the request offers", () => {
    const all = buildFileAcquisitionPlaybook();
    expect(all).toContain("`download_file`");
    const none = buildFileAcquisitionPlaybook(new Set());
    for (const tool of [
      "web_search",
      "web_fetch",
      "download_file",
      "shell_exec",
      "workspace_read"
    ]) {
      expect(none).not.toContain(tool);
    }
    expect(none).not.toContain("workspace_verify_project");
    const some = buildFileAcquisitionPlaybook(new Set(["download_file", "shell_exec"]));
    expect(some).toContain("`download_file`");
    expect(some).toContain("`shell_exec`");
    expect(some).not.toContain("web_search");
  });

  it("does not inject the playbook after a passing integration/smoke check", () => {
    const ledger = new EvidenceLedger();
    appendPass(ledger, "workspace_integration_check");
    expect(acquisitionChecksAlreadyPassed(ledger)).toBe(true);
    expect(
      shouldInjectFileAcquisitionPlaybook({
        userMessage: "download the asset pack.zip",
        evidenceLedger: ledger
      })
    ).toBe(false);
  });

  it("still injects when acquisition is requested and checks have not passed", () => {
    expect(
      shouldInjectFileAcquisitionPlaybook({
        userMessage: "fetch the fonts from inter-4.0.zip"
      })
    ).toBe(true);
  });
});
