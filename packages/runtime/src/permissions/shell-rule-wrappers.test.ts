import { describe, expect, it } from "vitest";

import { evaluatePermissionRules } from "./permission-rules.js";
import { parsePermissionRule } from "./permission-rule-parse.js";
import { shellRuleMatchesOnlyBySuffix } from "./shell-rule-suffix-match.js";

const ROOT = "/ws";
const shell = (command: string) => ({ toolName: "shell_exec", command });

/** One deny rule per program, with a command that rule must stop. */
const GUARDED: ReadonlyArray<{ rule: string; command: string }> = [
  { rule: "rm:*", command: "rm -rf build" },
  { rule: "git push:*", command: "git push origin main" },
  { rule: "terraform apply:*", command: "terraform apply -auto-approve" },
  { rule: "pnpm publish:*", command: "pnpm publish" },
  { rule: "npm publish:*", command: "npm publish" },
  { rule: "docker rm:*", command: "docker rm web" },
  { rule: "kubectl delete:*", command: "kubectl delete pod web" },
  { rule: "cargo publish:*", command: "cargo publish" },
  { rule: "make install:*", command: "make install" },
  { rule: "aws s3 rm:*", command: "aws s3 rm s3://bucket/key" }
];

/** Every wrapper spelling in front of the command, including each value-taking option. */
const WRAPPERS = [
  "",
  "sudo ",
  "sudo --user root ",
  "sudo -u root ",
  "env FOO=1 ",
  "env --chdir /tmp ",
  "env -u HOME ",
  "exec -a name ",
  "nice --adjustment 5 ",
  "nice -n 5 ",
  "time -f %e ",
  "timeout 5 ",
  "stdbuf -o L ",
  "stdbuf -oL ",
  "caffeinate -t 5 ",
  "xargs --max-args 1 ",
  "xargs -n 1 ",
  "watch -n 5 ",
  "flock /tmp/lock ",
  "flock -w 5 /tmp/lock ",
  "taskset 1 ",
  "taskset -c 0-3 ",
  "chroot /srv ",
  "ssh host ",
  "ssh -p 22 host ",
  "parallel ",
  "busybox ",
  "nohup ",
  "setsid ",
  // Not declared anywhere: the unknown-option and unknown-wrapper spellings.
  "frobnicate ",
  "frobnicate --opt value ",
  "frobnicate -x "
];

const STRING_WRAPPERS = [
  (c: string) => `su -c '${c}'`,
  (c: string) => `script -qc '${c}' /dev/null`,
  (c: string) => `ssh host '${c}'`,
  (c: string) => `watch '${c}'`,
  (c: string) => `bash -c '${c}'`
];

/** Unknown dashed words between the program and its subcommand. */
function withUnknownOption(command: string): string[] {
  const [program, ...rest] = command.split(" ");
  return [
    `${program} --unknown-flag ${rest.join(" ")}`,
    `${program} --unknown=value ${rest.join(" ")}`,
    `${program} -Q ${rest.join(" ")}`,
    `${program} --unknown value ${rest.join(" ")}`
  ];
}

function decide(ruleText: string, command: string, extra: readonly string[] = []) {
  const deny = parsePermissionRule(`Bash(${ruleText})`, "deny", "project")!;
  const allows = extra.map((text) => parsePermissionRule(`Bash(${text})`, "allow", "user")!);
  return evaluatePermissionRules([...allows, deny], shell(command), ROOT, "linux");
}

describe("deny rules hold behind wrappers and unknown options", () => {
  for (const { rule, command } of GUARDED) {
    describe(rule, () => {
      for (const wrapper of WRAPPERS) {
        it(`${wrapper}${command}`, () => {
          const verdict = decide(rule, `${wrapper}${command}`);
          expect(verdict).toBeDefined();
          expect(verdict!.decision).not.toBe("allow");
        });
      }
      for (const wrap of STRING_WRAPPERS) {
        it(wrap(command), () => {
          expect(decide(rule, wrap(command))?.decision).not.toBe("allow");
        });
      }
      for (const spelled of withUnknownOption(command)) {
        it(spelled, () => {
          expect(decide(rule, spelled)?.decision).not.toBe("allow");
        });
      }
    });
  }

  it("denies outright where the wrapper and its options are declared", () => {
    expect(decide("rm:*", "taskset 1 rm -rf build")?.decision).toBe("deny");
    expect(decide("rm:*", "stdbuf -o L rm -rf build")?.decision).toBe("deny");
    expect(decide("terraform apply:*", "terraform -chdir=infra apply")?.decision).toBe("deny");
    expect(decide("pnpm publish:*", "pnpm --filter web publish")?.decision).toBe("deny");
    expect(decide("cargo publish:*", "cargo +nightly publish")?.decision).toBe("deny");
    expect(decide("make install:*", "make -C src install")?.decision).toBe("deny");
    expect(decide("aws s3 rm:*", "aws --profile prod s3 rm s3://b/k")?.decision).toBe("deny");
    expect(decide("docker rm:*", "docker container rm web")?.decision).toBe("deny");
    expect(decide("npm publish:*", "npm --otp 123456 publish")?.decision).toBe("deny");
  });

  it("asks (not denies) when the rule's words appear only behind an unknown wrapper", () => {
    const verdict = decide("rm:*", "frobnicate -x rm -rf build");
    expect(verdict?.decision).toBe("ask");
    expect(verdict?.unverifiable).toBe(true);
  });
});

describe("a deny rule still beats an allow rule behind global options", () => {
  const allow = ["npm:*"];
  it("npm --otp 1 publish stays denied", () => {
    expect(decide("npm publish:*", "npm --otp 1 publish", allow)?.decision).toBe("deny");
  });
  it("an undeclared value option cannot slip past the allow rule", () => {
    for (const command of ["npm --newopt 1 publish", "npm --newopt=1 publish", "npm -Z publish"]) {
      expect(decide("npm publish:*", command, allow)?.decision, command).not.toBe("allow");
    }
  });
  it("a plain allowed npm command is still allowed", () => {
    expect(decide("npm publish:*", "npm --otp 1 test", allow)?.decision).toBe("allow");
  });
});

describe("harmless commands stay unaffected by an unrelated deny", () => {
  it("does not ask for commands that never mention the rule's words", () => {
    for (const command of ["echo hello", "ls -la", "git status", "npm test", "cat notes.txt"]) {
      for (const { rule } of GUARDED) {
        expect(decide(rule, command), `${rule}: ${command}`).toBeUndefined();
      }
    }
  });

  it("does not read a quoted argument as a command word", () => {
    for (const command of [
      'git commit -m "rm -rf build"',
      "echo 'rm -rf x'",
      'grep "git push" notes.txt'
    ]) {
      expect(decide("rm:*", command), command).toBeUndefined();
      expect(decide("git push:*", command), command).toBeUndefined();
    }
  });

  it("does not ask where the rule's word is the verb or operand of another program", () => {
    for (const command of [
      "git rm x",
      "npm rm x",
      "docker rm c",
      "pnpm rm",
      "brew rm",
      "git -C sub rm x"
    ]) {
      expect(decide("rm:*", command), command).toBeUndefined();
    }
    for (const command of [
      "man curl",
      "which curl",
      "brew install curl",
      "apt install curl",
      "command -v curl",
      "type curl"
    ]) {
      expect(decide("curl:*", command), command).toBeUndefined();
    }
    for (const command of ["git stash push", "git log --grep push", "git stash push -m x"]) {
      expect(decide("git push:*", command), command).toBeUndefined();
    }
  });

  it("still asks where a dispatcher runs the rule's word as a command", () => {
    for (const command of [
      "docker exec c rm -rf /",
      "kubectl exec p -- rm -rf /",
      "pnpm exec rm x"
    ]) {
      expect(decide("rm:*", command)?.decision, command).toBe("ask");
    }
  });

  it("asks where the rule's word stands as a plain argument (fail closed by design)", () => {
    // `echo rm -rf x` runs echo, but a word-order read cannot tell it from a
    // wrapper the tables do not know; the cost is one dialog.
    expect(decide("rm:*", "echo rm -rf x")?.decision).toBe("ask");
  });
});

describe("shellRuleMatchesOnlyBySuffix", () => {
  const rm = { value: "rm", prefix: true };
  it("is false for an exact position match and for lines without the word", () => {
    expect(shellRuleMatchesOnlyBySuffix("rm -rf x", rm, "linux")).toBe(false);
    expect(shellRuleMatchesOnlyBySuffix("ls", rm, "linux")).toBe(false);
  });
  it("is true behind an unknown wrapper and inside a string argument", () => {
    expect(shellRuleMatchesOnlyBySuffix("zzz rm -rf x", rm, "linux")).toBe(true);
    expect(shellRuleMatchesOnlyBySuffix("su -c 'cd a && rm -rf x'", rm, "linux")).toBe(true);
  });
});

describe("suffix matching stays linear", () => {
  const rm = { value: "rm", prefix: true };
  it("reads a 20k-word line in well under a second", () => {
    for (const body of ["word ".repeat(20000), "rm ".repeat(20000)]) {
      const started = performance.now();
      shellRuleMatchesOnlyBySuffix(`cat <<EOF\n${body}\nEOF\nzzz ${body}`, rm, "linux");
      expect(performance.now() - started).toBeLessThan(1500);
    }
  });
});
