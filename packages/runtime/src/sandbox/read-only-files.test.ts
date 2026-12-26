import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it } from "vitest";
import { deniedReadOnlyDocuments } from "./denial-targets.js";
import { sandboxEscalateHint } from "./escalate-guidance.js";
import { readOnlyFilePaths } from "./project-protected-paths.js";
import { buildBwrapArgv } from "./linux-bwrap.js";
import { buildSeatbeltProfile, escapeSeatbeltPath } from "./profile-generator.js";
import { windowsProjectDenies } from "./windows-project-denies.js";

function libraryWithDocument(): { workspace: string; library: string; document: string } {
  const workspace = fs.realpathSync(makeTempDirSync("mokun-ro-ws-"));
  const library = fs.realpathSync(makeTempDirSync("mokun-ro-library-"));
  const document = path.join(library, "budget.docx");
  fs.writeFileSync(document, "x");
  return { workspace, library, document };
}

describe("project documents kept In context are read-only to the shell", () => {
  const priorBwrap = process.env.MOKUN_BWRAP_PATH;
  afterEach(() => {
    if (priorBwrap === undefined) delete process.env.MOKUN_BWRAP_PATH;
    else process.env.MOKUN_BWRAP_PATH = priorBwrap;
  });

  it("denies write and unlink on the file after the folder's allow (Seatbelt)", () => {
    const { workspace, library, document } = libraryWithDocument();
    const profile = buildSeatbeltProfile({
      workspaceRoot: workspace,
      fullNetwork: false,
      extraWritablePaths: [library],
      readOnlyFiles: [document]
    });
    const allow = profile.indexOf(`(allow file-write* (subpath ${escapeSeatbeltPath(library)}))`);
    const write = profile.indexOf(`(deny file-write* (literal ${escapeSeatbeltPath(document)}))`);
    const unlink = profile.indexOf(
      `(deny file-write-unlink (literal ${escapeSeatbeltPath(document)}))`
    );
    expect(allow).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(allow);
    expect(unlink).toBeGreaterThan(allow);
    expect(profile).not.toContain(`(deny file-write* (subpath ${escapeSeatbeltPath(library)}))`);
  });

  it("covers a link to the file by its resolved path too", () => {
    const { library, document } = libraryWithDocument();
    const link = path.join(library, "alias.docx");
    fs.symlinkSync(document, link);
    expect(readOnlyFilePaths([link]).sort()).toEqual([link, document].sort());
  });

  it("binds an existing file read-only over itself, and skips a missing one (bwrap)", () => {
    const { workspace, library, document } = libraryWithDocument();
    const fakeBwrap = path.join(workspace, "bwrap");
    fs.writeFileSync(fakeBwrap, "#!/bin/sh\n", { mode: 0o755 });
    process.env.MOKUN_BWRAP_PATH = fakeBwrap;
    const { argv } = buildBwrapArgv(
      {
        workspaceRoot: workspace,
        fullNetwork: false,
        extraWritablePaths: [library],
        readOnlyFiles: [document, path.join(library, "missing.docx")]
      },
      ["/bin/true"]
    );
    const writableBind = argv.findIndex((arg, i) => arg === "--bind" && argv[i + 1] === library);
    const readOnlyBind = argv.findIndex(
      (arg, i) => arg === "--ro-bind" && argv[i + 1] === document && argv[i + 2] === document
    );
    expect(writableBind).toBeGreaterThan(-1);
    expect(readOnlyBind).toBeGreaterThan(writableBind);
    expect(argv.filter((arg) => arg.endsWith("missing.docx"))).toEqual([]);
  });

  it("denies the file to the Windows sandbox account", () => {
    const { workspace, library, document } = libraryWithDocument();
    const { denyWrite } = windowsProjectDenies({
      workspaceRoot: workspace,
      fullNetwork: false,
      extraWritablePaths: [library],
      readOnlyFiles: [document]
    });
    expect(denyWrite).toContain(document);
  });

  it("names the document a denial line mentions, by absolute or relative spelling", () => {
    const { library, document } = libraryWithDocument();
    const documents = [{ path: document, name: "Budget plan" }];
    const absolute = `sh: ${document}: Operation not permitted`;
    expect(deniedReadOnlyDocuments(absolute, undefined, documents)).toEqual(documents);
    expect(
      deniedReadOnlyDocuments("rm: budget.docx: Operation not permitted", library, documents)
    ).toEqual(documents);
    expect(
      deniedReadOnlyDocuments("rm: notes.txt: Operation not permitted", library, documents)
    ).toEqual([]);
    const hint = sandboxEscalateHint("sandbox-exec", {
      output: absolute,
      cwd: library,
      readOnlyDocuments: documents
    });
    expect(hint).toContain("Budget plan is a project document kept In context");
  });
});
