import { describe, expect, it } from "vitest";
import {
  segmentRedirectTargets,
  segmentShellWriteTargets,
  segmentTeeTargets,
  stripHeredocBodies
} from "./shell-redirect-targets.js";

describe("segmentRedirectTargets", () => {
  it("reads real redirections", () => {
    expect(segmentRedirectTargets("echo hi > out.txt")).toEqual(["out.txt"]);
    expect(segmentRedirectTargets("echo hi >>log.txt")).toEqual(["log.txt"]);
    expect(segmentRedirectTargets("cmd &> all.log")).toEqual(["all.log"]);
    expect(segmentRedirectTargets("cmd 2>err.log")).toEqual(["err.log"]);
    expect(segmentRedirectTargets('cmd > "my file.txt"')).toEqual(["my file.txt"]);
    expect(segmentRedirectTargets("cmd 2>/dev/null")).toEqual(["/dev/null"]);
  });

  it("ignores comparisons inside quoted inline code (night eval false blocks)", () => {
    expect(
      segmentRedirectTargets(`node -e 'const failed = 0; if (failed > 0) process.exit(1)'`)
    ).toEqual([]);
    expect(segmentRedirectTargets(`python3 -c "assert len(x) > capacity, (5):"`)).toEqual([]);
    expect(segmentRedirectTargets(`node -e "console.log(15000 > 0)" > result.txt`)).toEqual([
      "result.txt"
    ]);
  });

  it("skips descriptor duplication and process substitution; reads >= as a file named =x", () => {
    expect(segmentRedirectTargets("npm test 2>&1")).toEqual([]);
    expect(segmentRedirectTargets("cmd >&2")).toEqual([]);
    expect(segmentRedirectTargets("diff a >(cat)")).toEqual([]);
    expect(segmentRedirectTargets("python3 -c 'print(1>=0)'")).toEqual([]);
    expect(segmentRedirectTargets("ls >=x")).toEqual(["=x"]);
  });
});

describe("segmentTeeTargets", () => {
  it("reads tee file arguments up to a redirection", () => {
    expect(segmentTeeTargets("tee -a out.log")).toEqual(["out.log"]);
    expect(segmentTeeTargets("sudo tee /etc/hosts > /dev/null")).toEqual(["/etc/hosts"]);
    expect(segmentTeeTargets("echo tee")).toEqual([]);
    expect(segmentTeeTargets("grep tee notes.txt")).toEqual([]);
  });
});

describe("stripHeredocBodies", () => {
  it("drops body lines and keeps the operator line", () => {
    const command = "python3 <<'EOF'\nif a > b:\n    print(1)\nEOF\necho done > done.txt";
    const stripped = stripHeredocBodies(command);
    expect(stripped).not.toContain("a > b");
    expect(stripped).toContain("python3 <<'EOF'");
    expect(stripped).toContain("echo done > done.txt");
  });

  it("keeps a heredoc redirect target visible", () => {
    const stripped = stripHeredocBodies("cat > src/a.ts << 'EOF'\nconst x = a > b;\nEOF");
    expect(segmentShellWriteTargets(stripped.split("\n")[0]!)).toEqual(["src/a.ts"]);
    expect(stripped).not.toContain("a > b");
  });

  it("leaves here-strings, quoted << and shifts alone", () => {
    expect(stripHeredocBodies("cat <<< 'x > y'\nls")).toBe("cat <<< 'x > y'\nls");
    expect(stripHeredocBodies('echo "a << b"\nls')).toBe('echo "a << b"\nls');
    expect(stripHeredocBodies("echo $((1<<2))\nls")).toBe("echo $((1<<2))\nls");
  });
});
