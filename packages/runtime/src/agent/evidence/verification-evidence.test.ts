import { describe, expect, it } from "vitest";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { EvidenceLedger } from "./evidence-ledger.js";
import {
  outcomeFromVerificationResult,
  preexistingFailureResult,
  recordVerificationEvidence,
  modelCheckCall,
  openFailedChecks
} from "./verification-evidence.js";
import { appendToolVisionMarker } from "../../tools/tool-result-vision.js";
import {
  hasFreshVerificationPass,
  hasFreshVerificationSatisfied,
  hasFreshVerificationSkip,
  isBrowserVerifyInfrastructureWaived
} from "./verification-freshness.js";

describe("verification evidence — browser infra skip", () => {
  it("maps infrastructure browser failures to skip", () => {
    const parsed = outcomeFromVerificationResult(
      JSON.stringify({
        success: false,
        failure_class: "infrastructure",
        playwright_available: false,
        summary: "BROWSER VERIFY UNAVAILABLE",
        install_hint: "hint"
      })
    );
    expect(parsed.outcome).toBe("skip");
  });

  it("maps unreadable verifier output to unknown: no waiver, no product failure", () => {
    for (const raw of ["not-json at all", '{"success": tru', "<error>Tool x failed</error>"]) {
      const parsed = outcomeFromVerificationResult(raw);
      expect(parsed.outcome).toBe("unknown");
      expect(parsed.summary).toContain("unreadable");
    }
  });

  it("keeps an unrecognised-infrastructure unreadable result from satisfying evidence", async () => {
    const root = await makeTempDir("mokun-unreadable-evidence-");
    await writeFile(path.join(root, "index.html"), "<html></html>", "utf8");
    const ledger = new EvidenceLedger();
    const options = {
      ledger,
      workspaceRoot: root,
      checkId: "behavioral_verify",
      subjects: ["index.html"]
    };
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["index.html"],
      results: [{ name: "behavioral_verify", content: "verifier crashed" }]
    });
    expect(ledger.all()[0]?.outcome).toBe("unknown");
    expect(await hasFreshVerificationSatisfied(options)).toBe(false);
    expect(await hasFreshVerificationPass(options)).toBe(false);
    expect(await hasFreshVerificationSkip(options)).toBe(false);
    expect(
      await isBrowserVerifyInfrastructureWaived({
        ledger,
        workspaceRoot: root,
        subjects: ["index.html"]
      })
    ).toBe(false);
  });

  it("books a pre-existing-only failure as partial, satisfied for gates but never a pass", async () => {
    const root = await makeTempDir("mokun-preexisting-evidence-");
    await writeFile(path.join(root, "a.ts"), "export const a = 1;\n", "utf8");
    const ledger = new EvidenceLedger();
    const parsed = outcomeFromVerificationResult(preexistingFailureResult("old failures only"));
    expect(parsed).toEqual({ outcome: "partial", summary: "old failures only", preexisting: true });
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: ["a.ts"],
      results: [{ name: "workspace_verify_project", content: preexistingFailureResult("old") }]
    });
    const record = ledger.all()[0]!;
    expect(record.outcome).toBe("partial");
    expect(record.preexisting).toBe(true);
    const options = {
      ledger,
      workspaceRoot: root,
      checkId: "workspace_verify_project",
      subjects: ["a.ts"]
    };
    expect(await hasFreshVerificationSatisfied(options)).toBe(true);
    expect(await hasFreshVerificationPass(options)).toBe(true);
    // An ordinary partial result carries no such attribution.
    expect(
      outcomeFromVerificationResult(JSON.stringify({ success: false, partial: true }))
    ).toEqual({ outcome: "partial", summary: "Verification completed." });
  });

  it("keeps product browser failures as fail", () => {
    const parsed = outcomeFromVerificationResult(
      JSON.stringify({
        success: false,
        playwright_available: true,
        failure_class: "product",
        summary: "Console errors detected."
      })
    );
    expect(parsed.outcome).toBe("fail");
  });

  it("waives browser verify when behavioral evidence is skip", async () => {
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: "/tmp",
      subjects: ["index.html"],
      results: [
        {
          name: "behavioral_verify",
          content: JSON.stringify({
            success: false,
            failure_class: "infrastructure",
            playwright_available: false,
            summary: "BROWSER VERIFY UNAVAILABLE",
            install_hint: "hint"
          })
        }
      ]
    });
    await expect(
      isBrowserVerifyInfrastructureWaived({
        ledger,
        workspaceRoot: "/tmp",
        subjects: ["index.html"]
      })
    ).resolves.toBe(true);
  });
});

describe("verification evidence — what a model-requested check covers", () => {
  const PASS = JSON.stringify({ success: true, summary: "page ok" });
  const FILES = ["a.html", "a.css", "a.js", "b.html"];

  async function projectWith(files: string[]): Promise<string> {
    const root = await makeTempDir("mokun-call-evidence-");
    for (const file of files) await writeFile(path.join(root, file), `/* ${file} */`, "utf8");
    return root;
  }

  async function modelVerifiesPageA(root: string, changed: string[]): Promise<EvidenceLedger> {
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: changed,
      results: [
        {
          name: "workspace_browser_verify",
          content: PASS,
          args: JSON.stringify({ html_path: "a.html" }),
          openedFiles: ["a.html", "a.css", "a.js"]
        }
      ],
      modelCall: { writeEpoch: 3 }
    });
    return ledger;
  }

  const covered = (ledger: EvidenceLedger, root: string, subjects: string[]) =>
    hasFreshVerificationPass({
      ledger,
      workspaceRoot: root,
      checkId: "workspace_browser_verify",
      subjects
    });

  it("covers the page and the css and js it loaded, not another changed page", async () => {
    const root = await projectWith(FILES);
    const ledger = await modelVerifiesPageA(root, ["a.html", "a.css", "a.js"]);
    expect(await covered(ledger, root, ["a.html", "a.css", "a.js"])).toBe(true);

    const both = await modelVerifiesPageA(root, FILES);
    expect(ledger.all()[0]?.subject).toEqual(["a.css", "a.html", "a.js"]);
    expect(both.all()[0]?.subject).toEqual(["a.css", "a.html", "a.js"]);
    expect(await covered(both, root, FILES)).toBe(false);
    expect(await covered(both, root, ["b.html"])).toBe(false);
  });

  it("keeps covering changed files no page check could open", async () => {
    const files = ["a.html", "README.md", "package.json", "server.js"];
    const root = await projectWith(files);
    const ledger = await modelVerifiesPageA(root, files);
    expect(await covered(ledger, root, files)).toBe(true);
  });

  it("still stales the page when a css file it loaded changes afterwards", async () => {
    const root = await projectWith(FILES);
    const ledger = await modelVerifiesPageA(root, ["a.html", "a.css"]);
    expect(await covered(ledger, root, ["a.html", "a.css"])).toBe(true);
    await writeFile(path.join(root, "a.css"), "body{color:red}", "utf8");
    expect(await covered(ledger, root, ["a.html", "a.css"])).toBe(false);
  });

  it("lets a pass that came with a screenshot answer a red run, and a red one stay open", async () => {
    const root = await projectWith(FILES);
    const withScreenshot = (success: boolean, summary: string) =>
      appendToolVisionMarker(
        `${JSON.stringify({ success, summary })}\n[Verify screenshot attached for vision: /shots/v.png]`,
        [{ id: "v", originalPath: "/shots/v.png", width: 1280, height: 800 } as never]
      );
    const ledger = new EvidenceLedger();
    const verify = (content: string) =>
      recordVerificationEvidence({
        ledger,
        workspaceRoot: root,
        subjects: FILES,
        results: [
          {
            name: "workspace_browser_verify",
            content,
            args: JSON.stringify({ url: "http://localhost:5173/" })
          }
        ],
        modelCall: { writeEpoch: 1 }
      });
    const open = () => openFailedChecks(ledger, 1, () => true).map((record) => record.summary);
    await verify(withScreenshot(false, "heading is wrong"));
    expect(open()).toEqual(["heading is wrong"]);
    await verify(withScreenshot(true, "page ok"));
    expect(open()).toEqual([]);
  });

  it("covers every changed file when the tool did not say what it opened", async () => {
    const root = await projectWith(FILES);
    const ledger = new EvidenceLedger();
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: FILES,
      results: [
        {
          name: "workspace_browser_verify",
          content: PASS,
          args: JSON.stringify({ url: "http://localhost:5173/" })
        }
      ],
      modelCall: { writeEpoch: 1 }
    });
    expect(await covered(ledger, root, FILES)).toBe(true);
    expect(ledger.all()[0]?.call?.target).toBe("http://localhost:5173/");
  });

  it("keeps the call only for the model's own checks and the spec identity for every check", async () => {
    const root = await projectWith(FILES);
    const ledger = new EvidenceLedger();
    const result = { name: "workspace_browser_verify", content: PASS, args: "{}" };
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: FILES,
      results: [result]
    });
    await recordVerificationEvidence({
      ledger,
      workspaceRoot: root,
      subjects: FILES,
      results: [result],
      modelCall: { writeEpoch: 2 }
    });
    const [harness, model] = ledger.all();
    expect(harness?.call).toBeUndefined();
    expect(model?.call?.writeEpoch).toBe(2);
    expect(model?.identity.checkArgsHash).toBe(harness?.identity.checkArgsHash);
  });

  it("hashes arguments independent of key order", () => {
    const one = modelCheckCall(
      "workspace_browser_verify",
      '{"html_path":"a.html","clicks":["#x"]}',
      1
    );
    const two = modelCheckCall(
      "workspace_browser_verify",
      '{"clicks":["#x"],"html_path":"./a.html"}',
      1
    );
    const other = modelCheckCall(
      "workspace_browser_verify",
      '{"html_path":"a.html","clicks":["#y"]}',
      1
    );
    expect(one.target).toBe("a.html");
    expect(two.target).toBe("a.html");
    expect(one.argsHash).not.toBe(other.argsHash);
    expect(
      modelCheckCall("workspace_browser_verify", '{"clicks":["#x"],"html_path":"a.html"}', 1)
        .argsHash
    ).toBe(one.argsHash);
  });
});
