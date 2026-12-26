/**
 * What a call to `dialog`, `upload`, `downloads` and `pdf` means before it
 * reaches the page: how it resolves, where it may run, what asks and what is
 * judged as data leaving. The page-side behavior is in
 * `browser-pane-handoff.chromium.test.ts`.
 */

import { link, mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { describeBrowserCallForApproval } from "../../agent/presentation/formatters/tool-labels-browser-approval.js";
import {
  browserShowsExternalPage,
  browserUploadPaths
} from "../../agent/provenance/browser-call-facts.js";
import { assessFileEgress } from "../../agent/provenance/egress-destination-policy.js";
import { UntrustedContentLedger } from "../../agent/provenance/untrusted-content-ledger.js";
import { grantedLocalFileResolver } from "../definitions/handlers/workbench-tool-handlers.js";
import { resolveToolCallEffects, TOOL_EFFECTS } from "../tool-effects.js";
import { ignoredArgumentNotes } from "./browser-pane-argument-use.js";
import { planBrowserBatch } from "./browser-pane-batch.js";
import { resolveBrowserPaneCall } from "./browser-pane-call.js";
import { resolveBrowserPermissionSubject } from "./browser-pane-permission.js";
import { vetUploadFiles } from "./browser-pane-upload-files.js";

describe("resolving the calls", () => {
  it("reads dialog answers exactly and upload files in any spelling", () => {
    expect(resolveBrowserPaneCall({ action: "dialog", value: "Accept", text: "Mira" })).toEqual({
      action: "dialog",
      accept: true,
      text: "Mira"
    });
    expect(resolveBrowserPaneCall({ action: "dialog", value: "dismiss" })).toMatchObject({
      accept: false
    });
    expect(resolveBrowserPaneCall({ action: "dialog", value: "maybe" })).toMatchObject({
      accept: undefined
    });
    for (const files of [["a.txt", "b.txt"], '["a.txt","b.txt"]']) {
      expect(resolveBrowserPaneCall({ action: "upload", files })).toMatchObject({
        files: ["a.txt", "b.txt"]
      });
    }
    expect(resolveBrowserPaneCall({ action: "upload", path: "a.txt", ref: "e3" })).toMatchObject({
      files: ["a.txt"],
      target: { ref: "e3" }
    });
    expect(resolveBrowserPaneCall({ action: "downloads" })).toEqual({ action: "downloads" });
    expect(resolveBrowserPaneCall({ action: "pdf" })).toEqual({ action: "pdf" });
  });

  it("names an argument the action does not read", () => {
    expect(ignoredArgumentNotes({ action: "pdf", files: ["a.txt"] })).toEqual([
      "files: ignored by pdf, use action upload"
    ]);
    expect(ignoredArgumentNotes({ action: "upload", files: ["a.txt"], value: "x" })).toEqual([
      "value: ignored by upload"
    ]);
    expect(ignoredArgumentNotes({ action: "dialog", value: "accept", text: "x" })).toEqual([]);
  });

  it("keeps these actions out of a batch", () => {
    for (const action of ["dialog", "upload", "downloads", "pdf"]) {
      const plan = planBrowserBatch([{ action: "click", ref: "e1" }, { action }]);
      expect(plan).toMatchObject({ ok: true, stopped: { step: 2 } });
      expect(plan.ok && plan.stopped?.reason).toMatch(new RegExp(`${action} cannot run inside`));
      expect(planBrowserBatch([{ action }])).toMatchObject({ ok: false });
    }
  });

  it("runs evaluate anywhere in a batch and the page logs as its last step", () => {
    const steps = [
      { action: "click", ref: "e1" },
      { action: "evaluate", expression: "document.title" },
      { action: "screenshot" }
    ];
    expect(planBrowserBatch(steps)).toMatchObject({ ok: true });
    expect(planBrowserBatch([{ action: "click", ref: "e1" }, { action: "console" }])).toMatchObject(
      { ok: true }
    );
    const early = planBrowserBatch([{ action: "network" }, { action: "click", ref: "e1" }]);
    expect(early.ok && early.calls.map((c) => c.action)).toEqual(["network"]);
    expect(early.ok && early.stopped?.reason).toMatch(/network returns its output/);
  });
});

describe("where they may run", () => {
  it("counts a dialog answer and an upload as text entry on the host", () => {
    for (const args of [
      { action: "dialog", value: "accept" },
      { action: "upload", files: ["a"] }
    ]) {
      expect(resolveBrowserPermissionSubject(args, "https://shop.test/cart")).toMatchObject({
        url: "https://shop.test/cart",
        textEntry: true
      });
    }
    expect(resolveBrowserPermissionSubject({ action: "pdf" }, "https://shop.test/")).toMatchObject({
      textEntry: false
    });
  });

  it("says in the effect registry that a download list and a printed page read, an upload and an answer act", () => {
    const reads = (args: Record<string, unknown>) =>
      resolveToolCallEffects("browser", args)?.externalEffects !== true;
    expect(reads({ action: "downloads" })).toBe(true);
    expect(reads({ action: "pdf" })).toBe(true);
    expect(reads({ action: "upload", files: ["a"] })).toBe(false);
    expect(reads({ action: "dialog", value: "accept" })).toBe(false);
    expect(TOOL_EFFECTS.browser?.externalReadArguments).toEqual(["files"]);
  });
});

describe("what asks", () => {
  it("quotes the dialog as the page's text and names the files and the host", () => {
    const page = {
      url: "https://shop.test/cart?token=abc",
      tabs: [],
      dialog: { message: "Delete the cart?" }
    };
    expect(describeBrowserCallForApproval({ action: "dialog", value: "dismiss" }, page)).toBe(
      "Dismiss the page dialog: “Delete the cart?”\non shop.test/cart"
    );
    expect(
      describeBrowserCallForApproval({ action: "dialog", value: "accept", text: "Mira" }, page)
    ).toContain("answer “Mira”");
    expect(
      describeBrowserCallForApproval(
        { action: "dialog", value: "accept" },
        { url: page.url, tabs: [] }
      )
    ).toContain("none is open");
    expect(
      describeBrowserCallForApproval(
        {
          action: "upload",
          target: { selector: "#cv" },
          files: ["docs/cv.pdf", "/Users/x/id.png"]
        },
        page
      )
    ).toBe("Upload docs/cv.pdf, /Users/x/id.png into the element “#cv”\non shop.test/cart");
    expect(describeBrowserCallForApproval({ action: "pdf" }, page)).toContain(
      "Save the page as a PDF"
    );
  });
});

describe("data leaving", () => {
  const exposed = (): UntrustedContentLedger => {
    const ledger = new UntrustedContentLedger();
    ledger.noteTaintedSource("uploads/report.pdf");
    return ledger;
  };
  const args = JSON.stringify({ action: "upload", files: ["notes.txt"] });

  it("judges the files of an upload once untrusted content is in the chat, and only then", () => {
    expect(
      assessFileEgress({ toolName: "browser", argumentsJson: args, ledger: exposed() })
    ).toEqual(["notes.txt"]);
    expect(
      assessFileEgress({
        toolName: "browser",
        argumentsJson: args,
        ledger: new UntrustedContentLedger()
      })
    ).toEqual([]);
    expect(
      assessFileEgress({
        toolName: "browser",
        argumentsJson: '{"action":"pdf"}',
        ledger: exposed()
      })
    ).toEqual([]);
    expect(browserUploadPaths({ action: "upload", files: ["a", "b"] })).toEqual(["a", "b"]);
  });

  it("counts a dialog's text as page content wherever the answer carries it", () => {
    const waiting = JSON.stringify({
      success: true,
      action: "tabs",
      url: "https://shop.test/",
      waitingOnUser: 'a confirm dialog from shop.test: "Delete?"'
    });
    expect(browserShowsExternalPage({ action: "tabs" }, waiting)).toBe(true);
    expect(browserShowsExternalPage({ action: "tabs" }, '{"url":"https://shop.test/"}')).toBe(
      false
    );
    expect(
      browserShowsExternalPage(
        { action: "dialog", value: "accept" },
        '{"url":"https://shop.test/"}'
      )
    ).toBe(true);
  });
});

describe("vetUploadFiles", () => {
  it("lets a plain workspace file through and refuses what must not leave", async () => {
    const root = await makeTempDir("mokun-upload-");
    const resolve = grantedLocalFileResolver(root, []);
    await writeFile(path.join(root, "a.txt"), "hello");
    await writeFile(path.join(root, ".env.local"), "K=v");
    await mkdir(path.join(root, ".aws"));
    await writeFile(path.join(root, ".aws", "credentials"), "k");
    await writeFile(path.join(root, "id_rsa"), "k");
    await writeFile(path.join(root, "c.txt"), "twin");
    await link(path.join(root, "c.txt"), path.join(root, "b.txt"));
    await symlink("/etc/hosts", path.join(root, "hosts-link"));
    await mkdir(path.join(root, "dir"));

    const ok = await vetUploadFiles(["a.txt"], resolve);
    expect(ok).toMatchObject({ ok: true, bytes: 5 });
    const refusal = async (file: string) => {
      const vetted = await vetUploadFiles([file], resolve);
      return vetted.ok ? "allowed" : vetted.error;
    };
    expect(await refusal(".env.local")).toMatch(/holds credentials/);
    expect(await refusal(".aws/credentials")).toMatch(/holds credentials/);
    expect(await refusal("id_rsa")).toMatch(/holds credentials/);
    expect(await refusal("b.txt")).toMatch(/hard links/);
    expect(await refusal("hosts-link")).toMatch(
      /outside the workspace|not a file in the workspace/
    );
    expect(await refusal("dir")).toMatch(/not a plain file/);
    expect(await refusal("missing.txt")).toMatch(/not a file in the workspace/);
    expect(await vetUploadFiles([], resolve)).toMatchObject({ ok: false });
    expect(await vetUploadFiles(["a.txt"], undefined)).toMatchObject({ ok: false });
  });

  it("refuses a total over the cap before anything is sent", async () => {
    const root = await makeTempDir("mokun-upload-");
    await writeFile(path.join(root, "one.bin"), Buffer.alloc(6 * 1024 * 1024));
    await writeFile(path.join(root, "two.bin"), Buffer.alloc(6 * 1024 * 1024));
    const vetted = await vetUploadFiles(["one.bin", "two.bin"], grantedLocalFileResolver(root, []));
    expect(vetted.ok === false && vetted.error).toMatch(
      /12 MB.*at most 10 MB.*Nothing was uploaded/
    );
  });
});
