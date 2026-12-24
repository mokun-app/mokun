import { describe, expect, it } from "vitest";

import {
  checkShellFileReadPolicy,
  looksLikeShellFileReadCommand,
  pagerReadTargets
} from "./shell-file-read-policy.js";

const WS = "/Users/me/proj";

describe("shell-file-read-policy", () => {
  it("detects classic file dump commands", () => {
    expect(looksLikeShellFileReadCommand("cat /Users/me/proj/src/app/layout.tsx")).toBe(true);
    expect(looksLikeShellFileReadCommand("head -n 40 src/lib/session.ts")).toBe(true);
    expect(looksLikeShellFileReadCommand("tail -20 src/app/page.tsx")).toBe(true);
    expect(looksLikeShellFileReadCommand("bat src/middleware.ts")).toBe(true);
    expect(looksLikeShellFileReadCommand("sed -n '1,80p' src/app/page.tsx")).toBe(true);
  });

  it("allows non-read shell and heredoc/write shapes", () => {
    expect(looksLikeShellFileReadCommand("npx tsc --noEmit")).toBe(false);
    expect(looksLikeShellFileReadCommand("npm run build")).toBe(false);
    expect(looksLikeShellFileReadCommand("cat <<'EOF'\nhello\nEOF")).toBe(false);
    expect(looksLikeShellFileReadCommand("cat > src/out.txt <<'EOF'\nx\nEOF")).toBe(false);
    expect(looksLikeShellFileReadCommand("curl -s http://localhost:3000/api")).toBe(false);
  });

  it("detects dumpers after env assignments and in pipelines", () => {
    expect(looksLikeShellFileReadCommand("FOO=1 cat src/app/page.tsx")).toBe(true);
    expect(looksLikeShellFileReadCommand("cd src && head -n 20 app/page.tsx")).toBe(true);
  });

  it("detects python/node open().read() dumps", () => {
    expect(looksLikeShellFileReadCommand(`python3 -c "open('tower-defense.html').read()"`)).toBe(
      true
    );
    expect(
      looksLikeShellFileReadCommand(
        `cd /tmp && python3 -c "with open('x.html') as f: print(f.read())"`
      )
    ).toBe(true);
  });
});

describe("pagerReadTargets", () => {
  it("returns path arguments and skips flags, counts, and sed scripts", () => {
    expect(pagerReadTargets("cat src/app/page.tsx")).toEqual(["src/app/page.tsx"]);
    expect(pagerReadTargets("head -n 40 src/lib/session.ts")).toEqual(["src/lib/session.ts"]);
    expect(pagerReadTargets("tail -20 src/app/page.tsx")).toEqual(["src/app/page.tsx"]);
    expect(pagerReadTargets("cat -n next.config.ts")).toEqual(["next.config.ts"]);
  });

  it("is null for non-pager segments and for write redirects", () => {
    expect(pagerReadTargets("npm run build")).toBeNull();
    expect(pagerReadTargets("cat > out.txt")).toBeNull();
    expect(pagerReadTargets("cat <<'EOF'")).toBeNull();
    // sed is left to the broad classifier — the narrow airlock must not guess
    // whether `1,40p` is a path.
    expect(pagerReadTargets("sed -n '1,80p' src/app/page.tsx")).toBeNull();
  });

  it("ignores extensionless words so unparsed commands under-block", () => {
    expect(pagerReadTargets("cat README")).toEqual([]);
  });
});

describe("checkShellFileReadPolicy", () => {
  it("judges a relative read by the directory a cd moved to", () => {
    for (const command of [
      "cd /tmp/fixture-proj && cat notes.txt",
      "mkdir -p /tmp/fixture-proj && cd /tmp/fixture-proj && head -20 notes.txt"
    ]) {
      expect(checkShellFileReadPolicy(command, WS).allowed, command).toBe(true);
    }
    for (const command of [
      `cd ${WS}/src && cat app.ts`,
      "cd /tmp/fixture-proj && cd - && cat src/app.ts",
      "cat src/app.ts && cd /tmp/fixture-proj"
    ]) {
      expect(checkShellFileReadPolicy(command, WS).allowed, command).toBe(false);
    }
  });

  it("classifies an in-workspace pager read", () => {
    expect(checkShellFileReadPolicy("cat src/middleware.ts", WS).allowed).toBe(false);
  });

  it("blocks absolute paths inside the workspace", () => {
    expect(checkShellFileReadPolicy(`cat ${WS}/src/middleware.ts`, WS).allowed).toBe(false);
  });

  it("allows reads outside the workspace — logs are not workspace_read's job", () => {
    expect(
      checkShellFileReadPolicy("cat /var/folders/8r/T/next-panic-996b32b9.log", WS).allowed
    ).toBe(true);
    expect(checkShellFileReadPolicy("tail -f /tmp/dev-server.log", WS).allowed).toBe(true);
    expect(checkShellFileReadPolicy("cat /etc/hosts", WS).allowed).toBe(true);
  });

  it("leaves non-read shell alone", () => {
    expect(checkShellFileReadPolicy("npx tsc --noEmit", WS).allowed).toBe(true);
    expect(checkShellFileReadPolicy("npm run dev", WS).allowed).toBe(true);
    expect(checkShellFileReadPolicy("cat > src/out.txt", WS).allowed).toBe(true);
  });

  it("classifies the pager segment of a compound command", () => {
    expect(checkShellFileReadPolicy("npm run build; cat src/app/page.tsx", WS).allowed).toBe(false);
  });

  it("does not hard-block python open().read() (verify-first steer owns bug hunts)", () => {
    // Still classified as a file-dump for explore accounting, but always-on
    // airlock stays pager-only — refusal loops cost more than a short sniff.
    expect(
      looksLikeShellFileReadCommand(
        `python3 -c "with open('tower-defense.html') as f: print(f.read())"`
      )
    ).toBe(true);
    expect(
      checkShellFileReadPolicy(
        `python3 -c "with open('tower-defense.html') as f: print(f.read())"`,
        WS
      ).allowed
    ).toBe(true);
  });
});
