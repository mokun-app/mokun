import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";

import { buildPreflightContextPack, preflightKeywordCandidates } from "./preflight-context.js";

// Regression: rg was spawned with no path; under execFile its stdin is a pipe,
// so it searched stdin, hung until the 4 s timeout and found nothing — up to
// ~24 s per submit with zero hits.
const hasRg = (() => {
  try {
    execFileSync("rg", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

describe("buildPreflightContextPack", () => {
  it.skipIf(!hasRg)("finds keyword files quickly instead of timing out on stdin", async () => {
    const root = await makeTempDir("mokun-preflight-");
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "src", "invoice.ts"),
      "export function computeInvoiceTotal(lines: number[]): number {\n  return lines.length;\n}\n"
    );
    const started = Date.now();
    const pack = await buildPreflightContextPack({
      workspaceRoot: root,
      userMessage: "fix computeinvoicetotal rounding"
    });
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(pack).toContain("### src/invoice.ts");
  });

  it.skipIf(!hasRg)("leaves out a hit that has no definitions to show", async () => {
    const root = await makeTempDir("mokun-preflight-prose-");
    await mkdir(path.join(root, "src"), { recursive: true });
    await writeFile(
      path.join(root, "CHANGELOG.md"),
      "- A class with mixins now calls computeInvoiceTotal once.\n"
    );
    await writeFile(
      path.join(root, "src", "invoice.ts"),
      "export function computeInvoiceTotal(lines: number[]): number {\n  return lines.length;\n}\n"
    );
    const pack = await buildPreflightContextPack({
      workspaceRoot: root,
      userMessage: "fix computeinvoicetotal rounding",
      maxFiles: 1
    });
    expect(pack).toContain("### src/invoice.ts");
    expect(pack).not.toContain("CHANGELOG.md");
    expect(pack).not.toContain("no definitions");
  });
});

describe("buildPreflightContextPack and changed files", () => {
  const git = (root: string, ...args: string[]) =>
    execFileSync("git", args, { cwd: root, stdio: "ignore" });

  async function repository(): Promise<string> {
    const root = await makeTempDir("mokun-preflight-git-");
    await mkdir(path.join(root, "src"), { recursive: true });
    await mkdir(path.join(root, "artifacts", "scripts"), { recursive: true });
    await writeFile(
      path.join(root, "src", "ledger.ts"),
      "export function balance() {\n  return 1;\n}\n"
    );
    await writeFile(path.join(root, "src", "invoice.ts"), "export function invoiceTotal() {}\n");
    git(root, "init", "-q");
    git(root, "add", ".");
    git(
      root,
      "-c",
      "user.name=Dev",
      "-c",
      "user.email=dev@example.test",
      "commit",
      "-q",
      "-m",
      "one"
    );
    return root;
  }

  it("takes a modified tracked file as work in progress, not an untracked scratch file", async () => {
    const root = await repository();
    await writeFile(
      path.join(root, "src", "ledger.ts"),
      "export function balance() {\n  return 2;\n}\n"
    );
    await writeFile(path.join(root, "artifacts", "scripts", "draft.py"), "def win(a, b): ...\n");
    const pack = await buildPreflightContextPack({ workspaceRoot: root, userMessage: "weiter" });
    expect(pack).toContain("### src/ledger.ts");
    expect(pack).not.toContain("draft.py");
  });

  it("sends nothing when only an untracked file changed and the message names no file", async () => {
    const root = await repository();
    await writeFile(path.join(root, "artifacts", "scripts", "draft.py"), "def win(a, b): ...\n");
    expect(await buildPreflightContextPack({ workspaceRoot: root, userMessage: "weiter" })).toBe(
      null
    );
  });

  it("takes untracked files as work in progress while the repository has no commit", async () => {
    const root = await makeTempDir("mokun-preflight-fresh-");
    await writeFile(path.join(root, "app.ts"), "export function start() {}\n");
    git(root, "init", "-q");
    const pack = await buildPreflightContextPack({ workspaceRoot: root, userMessage: "weiter" });
    expect(pack).toContain("### app.ts");
  });

  it.skipIf(!hasRg)("puts the files the message names before work in progress", async () => {
    const root = await repository();
    await writeFile(
      path.join(root, "src", "ledger.ts"),
      "export function balance() {\n  return 2;\n}\n"
    );
    const pack = await buildPreflightContextPack({
      workspaceRoot: root,
      userMessage: "fix invoiceTotal rounding",
      maxFiles: 1
    });
    expect(pack).toContain("### src/invoice.ts");
    expect(pack).not.toContain("### src/ledger.ts");
  });
});

describe("preflightKeywordCandidates", () => {
  it("puts identifiers first and keeps words of every script, without stopwords", () => {
    expect(
      preflightKeywordCandidates("Bitte computeInvoiceTotal in src/invoice.ts reparieren")
    ).toEqual(["computeInvoiceTotal", "src/invoice.ts", "reparieren", "Bitte"]);
    expect(preflightKeywordCandidates("請求書の合計の丸めを直して。")).toEqual(
      expect.arrayContaining(["請求", "合計"])
    );
  });
});

describe("preflightKeywordCandidates scripts", () => {
  it("keeps identifier-shaped tokens first and words of any script", () => {
    const latin = preflightKeywordCandidates("Bitte fix computeTotal in src/billing/invoice.ts.");
    expect(latin.slice(0, 2).sort()).toEqual(["computeTotal", "src/billing/invoice.ts"]);
    const han = preflightKeywordCandidates("请修改 登录页面的验证逻辑 src/auth/login_form.ts。");
    expect(han).toContain("src/auth/login_form.ts");
    expect(han.some((word) => /^\p{Script=Han}{2,}$/u.test(word))).toBe(true);
    const cyr = preflightKeywordCandidates("Исправь «проверку пароля» (формы входа)");
    expect(cyr).toEqual(expect.arrayContaining(["проверку", "пароля", "формы", "входа"]));
  });
});

describe("buildPreflightContextPack keyword specificity", () => {
  it.skipIf(!hasRg)("skips a word that matches many files", async () => {
    const root = await makeTempDir("mokun-preflight-spec-");
    await mkdir(path.join(root, "src"), { recursive: true });
    for (const name of ["a", "b", "c", "d", "e"]) {
      await writeFile(
        path.join(root, "src", `${name}.ts`),
        `// please keep\nexport const ${name} = 1;\n`
      );
    }
    await writeFile(
      path.join(root, "src", "invoice.ts"),
      "// please keep\nexport function computeInvoiceTotal(): number {\n  return 1;\n}\n"
    );
    const pack = await buildPreflightContextPack({
      workspaceRoot: root,
      userMessage: "please fix computeInvoiceTotal"
    });
    expect(pack).toContain("### src/invoice.ts");
    expect(pack).not.toContain("### src/a.ts");
  });
});

describe("preflightKeywordCandidates edge runs", () => {
  it("trims punctuation around a token and handles a 100 KB punctuation token", () => {
    expect(preflightKeywordCandidates("see (src/invoice_total.ts), and ~/a.b!!")).toContain(
      "src/invoice_total.ts"
    );
    expect(preflightKeywordCandidates(`token_name${"!".repeat(100_000)}`)).toEqual(["token_name"]);
  });
});
