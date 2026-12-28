import { describe, expect, it } from "vitest";

import {
  RUNNER_PARTIALS,
  suggestShellCommandAllowPrefixes,
  suggestShellEscalationGrants
} from "./shell-allow-prefix-policy.js";
import { splitShellCommandDisplaySteps } from "../../sandbox/shell/shell-command-segments.js";
import { RUNNER_OPTION_HAZARDS } from "./shell-runner-hazards.js";
import { isShellCommandAllowed } from "./shell-allowlist-policy.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("suggestShellCommandAllowPrefixes", () => {
  it("offers the operation asked for, never the program that could run anything", () => {
    expect(suggestShellCommandAllowPrefixes("git pull --rebase origin main")).toEqual(["git pull"]);
    expect(suggestShellCommandAllowPrefixes("gh pr create")).toEqual(["gh pr"]);
  });

  it.each([
    ["npm run build -- --watch", "npm run build", "npm run deploy"],
    ["npm run-script build", "npm run-script build", "npm run-script deploy"],
    ["pnpm run lint", "pnpm run lint", "pnpm run release"],
    ["yarn run lint", "yarn run lint", "yarn run release"],
    ["bun run dev", "bun run dev", "bun run scripts/reset.ts"],
    ["deno task check", "deno task check", "deno task publish"]
  ])("names the script of `%s`", (command, prefix, other) => {
    const offered = suggestShellCommandAllowPrefixes(command);
    expect(offered).toEqual([prefix]);
    expect(isShellCommandAllowed(command, offered)).toBe(true);
    expect(isShellCommandAllowed(other, offered)).toBe(false);
  });

  it.each([
    "npm",
    "npm run",
    "npm exec",
    "git",
    "git rebase",
    "node",
    "python3",
    "bash",
    "sudo",
    "sudo npm",
    "sudo npm run",
    "sudo -n git",
    "env",
    "env FOO=1",
    "env FOO=1 node",
    "make"
  ])("offers nothing for `%s`: the stored line would cover all it can start", (command) => {
    expect(suggestShellCommandAllowPrefixes(command)).toEqual([]);
  });

  it("offers a script of the project by its path, with or without arguments", () => {
    expect(suggestShellCommandAllowPrefixes("./scripts/check.sh")).toEqual(["./scripts/check.sh"]);
    expect(suggestShellCommandAllowPrefixes("npm run -s build")).toEqual(["npm run -s build"]);
  });

  it("skips cd and does not flood with pipeline helpers", () => {
    expect(
      suggestShellCommandAllowPrefixes("cd /tmp/project && npm install && npm run test")
    ).toEqual(["npm install", "npm run test"]);
  });

  it("keeps pipelines as one display step", () => {
    expect(splitShellCommandDisplaySteps("cat package.json | jq .name | head -1")).toEqual([
      "cat package.json | jq .name | head -1"
    ]);
  });

  it("keeps 2>&1 with the command when splitting display steps", () => {
    expect(
      splitShellCommandDisplaySteps(
        "cd /tmp && python3 scripts/build_deck.py out.html 2>&1 | tail -20"
      )
    ).toEqual(["cd /tmp", "python3 scripts/build_deck.py out.html 2>&1 | tail -20"]);
  });

  it("still splits sequential chains for display", () => {
    expect(splitShellCommandDisplaySteps("cd apps && pnpm install && pnpm test")).toEqual([
      "cd apps",
      "pnpm install",
      "pnpm test"
    ]);
  });

  it("offers one rule for each command of a long line", () => {
    expect(
      suggestShellCommandAllowPrefixes(
        "npx tsc -p tsconfig.json && npx vitest run && npx eslint . && npx vitest run --coverage"
      )
    ).toEqual(["npx tsc", "npx vitest", "npx eslint"]);
  });

  it.each([
    "python3 -c 'print(1)'",
    "node -e \"require('fs')\"",
    "bash deploy.sh",
    "sudo launchctl list",
    "xargs rm < files.txt",
    "git -C repo status"
  ])("offers only the exact command for %s", (command) => {
    expect(suggestShellCommandAllowPrefixes(command)).toEqual([command]);
  });

  it("offers the bare name of an inert tool", () => {
    expect(suggestShellCommandAllowPrefixes("ls -la src")).toEqual(["ls"]);
  });

  it("offers no exact rule for a multi-line segment", () => {
    expect(suggestShellCommandAllowPrefixes("python3 -c 'a=1\nprint(a)'")).toEqual([]);
  });

  it("reads words the way the shell does: quotes dropped, backslashes applied", () => {
    expect(suggestShellCommandAllowPrefixes("git pull --rebase")).toEqual(["git pull"]);
    expect(suggestShellCommandAllowPrefixes("git 'pull' --rebase")).toEqual([
      "git 'pull' --rebase"
    ]);
    expect(suggestShellCommandAllowPrefixes('"git" "pull"')).toEqual(['"git" "pull"']);
    expect(suggestShellCommandAllowPrefixes("my\\ tool build")).toEqual(["my\\ tool build"]);
    expect(suggestShellCommandAllowPrefixes("r\\m -rf build")).toEqual(["r\\m -rf build"]);
  });
});

describe("prefixes the allowlist matcher honours", () => {
  it.each([
    "CI=1 npm test",
    "NODE_ENV=test npm run build -- --watch",
    "CI=1 FORCE_COLOR=0 git pull --rebase",
    "CI=1 ls -la src"
  ])("an offered prefix of %s allows the command it came from", (command) => {
    const prefixes = suggestShellCommandAllowPrefixes(command);
    expect(prefixes.length).toBeGreaterThan(0);
    expect(isShellCommandAllowed(command, prefixes)).toBe(true);
  });

  it("keeps the env assignment in the offered value, and never widens past it", () => {
    expect(suggestShellCommandAllowPrefixes("CI=1 npm test")).toEqual(["CI=1 npm test"]);
    const prefixes = suggestShellCommandAllowPrefixes("CI=1 npm test");
    expect(isShellCommandAllowed("npm test", prefixes)).toBe(false);
    expect(isShellCommandAllowed("NODE_OPTIONS=--require=x CI=1 npm test", prefixes)).toBe(false);
  });
});

describe("no offered grant lets a code-running variant through", () => {
  const CODE_RUNNING_BASES = [
    "perl -e 1",
    "awk 'BEGIN{}'",
    "ruby build.rb",
    "php build.php",
    "lua build.lua",
    "sed -n p f",
    "find . -name x",
    "tar tf a",
    "rsync a b",
    "ssh host ls",
    "curl https://example.test",
    "open file",
    "launchctl list",
    "dash build.sh",
    "fish build.fish",
    "pwsh build.ps1",
    "busybox ls",
    "watch ls",
    "script out",
    "nsenter -t 1",
    "tmux ls",
    "node build.js",
    "python3 build.py",
    "bash build.sh",
    "sh build.sh",
    "zsh build.sh",
    "osascript build.scpt",
    "env FOO=1 ls",
    "xargs ls",
    "sudo ls",
    "nohup ls",
    "timeout 5 ls",
    "sort a",
    "rg x",
    "date",
    "hostname"
  ];
  const CODE_RUNNING_SUBCOMMANDS = [
    "npm exec pkg",
    "npx pkg",
    "pnpm dlx pkg",
    "yarn dlx pkg",
    "bun x pkg",
    "uv run tool",
    "deno run main.ts",
    "go run .",
    "docker run img",
    "docker exec box ls",
    "docker compose run svc",
    "git config alias.x ls",
    "git -c core.pager=x log",
    "git submodule foreach ls",
    "bundle exec rake"
  ];
  // Each variant adds an option or program the grant was not asked for.
  const variants = (base: string) => [
    `${base} -e 'system("id")'`,
    `${base} -exec sh -c id \\;`,
    `${base} --to-command=id`,
    `${base} sh -c id`,
    `${base} --exec=id`
  ];

  it.each([...CODE_RUNNING_BASES, ...CODE_RUNNING_SUBCOMMANDS])(
    "%s: neither the dialog offer nor the escalation grant covers a variant",
    (command) => {
      const grants = [
        suggestShellCommandAllowPrefixes(command),
        suggestShellEscalationGrants(command)
      ];
      for (const list of grants) {
        for (const grant of list) {
          const [first = ""] = grant.split(" ");
          const covers = (c: string) => isShellCommandAllowed(c, [grant]);
          if (grant === command) continue;
          // Only a partial for a subcommand that is not code-running may stay.
          if (/^(?:git (?:pull|status)|npm (?:test|install|run)|npx \S+)$/.test(grant)) {
            continue;
          }
          for (const variant of variants(first)) {
            expect(covers(variant), `${grant} covers ${variant}`).toBe(false);
          }
        }
      }
    }
  );

  const RUNNERS = [
    "pytest -x tests/",
    "tsc --noEmit -p .",
    "eslint src --fix",
    "ruff check .",
    "ruff format src",
    "mypy src",
    "jest --ci",
    "vitest run a.test.ts",
    "prettier --check .",
    "black .",
    "flake8 src",
    "rubocop -a",
    "swiftlint lint",
    "golangci-lint run",
    "xcodebuild -scheme App build",
    "dotnet test"
  ];
  const INLINE_CODE_TAILS = [
    "&& id",
    "; id",
    "| sh",
    "$(id)",
    "`id`",
    "|| id",
    "> ~/.zshrc",
    "\n id"
  ];

  it.each(RUNNERS)(
    "%s: a runner partial survives argument changes, never inline code",
    (command) => {
      const offered = suggestShellCommandAllowPrefixes(command);
      expect(offered).toHaveLength(1);
      const grant = offered[0]!;
      expect(isShellCommandAllowed(command, offered)).toBe(true);
      expect(isShellCommandAllowed(`${grant} --other-flag x`, offered)).toBe(true);
      for (const tail of INLINE_CODE_TAILS) {
        expect(isShellCommandAllowed(`${grant} ${tail}`, offered), `${grant} ${tail}`).toBe(false);
      }
    }
  );

  it.each([
    ["prettier", "prettier --plugin=/tmp/x.mjs"],
    ["eslint", "eslint --rulesdir /tmp/r"],
    ["eslint", "eslint -c /tmp/x.js"],
    ["eslint", "eslint --parser /tmp/p.js"],
    ["jest", `jest --config '{"setupFiles":["/tmp/x.js"]}'`],
    ["jest", "jest --globalSetup /tmp/x.js"],
    ["jest", "jest --global-setup x.js"],
    ["vitest", "vitest --config /tmp/x.ts"],
    ["pytest", "pytest /tmp/evil"],
    ["pytest", "pytest ../evil"],
    ["pytest", "pytest ~/evil"],
    ["pytest", "pytest -p mod"],
    ["pytest", "pytest -o addopts=x"],
    ["rubocop", "rubocop -r /tmp/x.rb"],
    ["mypy", "mypy --config-file /tmp/x.ini"],
    ["dotnet", "dotnet test /tmp/Evil.csproj"],
    ["xcodebuild", "xcodebuild -project /tmp/Evil.xcodeproj"],
    ["xcodebuild", "xcodebuild -xcconfig x.xcconfig build"],
    ["tsc", "tsc -p ../other"],
    ["pytest", "pytest $EXTRA"],
    ["pytest", "pytest -p myplugin"],
    ["pytest", "pytest -p no:"],
    ["pytest", "pytest -p no:a -p evil"],
    ["jest", "jest --config=/tmp/jest.config.js"],
    ["jest", "jest --config=../jest.config.js"],
    ["jest", "jest --config=~/jest.config.js"],
    ["vitest", "vitest -c ../vitest.config.ts"],
    ["vitest", `vitest -c '{"x":1}'`],
    ["eslint", "eslint -c /tmp/.eslintrc.cjs"],
    ["eslint", "eslint -c $CFG"],
    ["dotnet", "dotnet test /p:CustomAfter=/tmp/x.targets"],
    ["dotnet", "dotnet test /p:X=../x.targets"],
    ["dotnet", "dotnet test /tmp/Evil.csproj /p:X=1"]
  ])("the %s grant does not cover `%s`", (runner, command) => {
    const grant = runner === "dotnet" ? "dotnet test" : runner;
    expect(isShellCommandAllowed(command, [grant], "/work/app")).toBe(false);
  });

  it.each([
    "pytest -x tests/unit",
    "eslint --fix src",
    "prettier --write .",
    "vitest run src/a.test.ts",
    "tsc --noEmit -p .",
    "xcodebuild -scheme App build",
    "pytest /work/app/tests",
    "xcodebuild -project App.xcodeproj -scheme App build",
    "CI=1 jest --ci",
    "pytest -p no:cacheprovider",
    "pytest -pno:cacheprovider tests",
    "jest --config=jest.config.js",
    "jest --config config/jest.config.js",
    "vitest -c vitest.config.ts",
    "eslint -c .eslintrc.cjs src",
    "eslint --config=.eslintrc.js",
    "dotnet test /p:Configuration=Release"
  ])("a runner grant keeps covering `%s`", (command) => {
    const base = command.replace(/^CI=1 /, "").split(" ")[0]!;
    const grant = command.startsWith("CI=1") ? "CI=1 jest" : base;
    expect(isShellCommandAllowed(command, [grant], "/work/app")).toBe(true);
  });

  it("every runner partial has an option-hazard row", () => {
    for (const program of Object.keys(RUNNER_PARTIALS)) {
      expect(Object.hasOwn(RUNNER_OPTION_HAZARDS, program), program).toBe(true);
    }
  });

  it("a runner partial is not offered for a path-qualified binary, an unlisted verb or make", () => {
    expect(suggestShellCommandAllowPrefixes("./tools/pytest -x")).toEqual(["./tools/pytest -x"]);
    expect(suggestShellCommandAllowPrefixes("ruff server")).toEqual(["ruff server"]);
    expect(suggestShellCommandAllowPrefixes("dotnet run")).toEqual(["dotnet run"]);
    expect(suggestShellCommandAllowPrefixes("make test SHELL=sh")).toEqual(["make test SHELL=sh"]);
    expect(suggestShellCommandAllowPrefixes("python -m pytest")).toEqual(["python -m pytest"]);
  });

  it("a bare base is offered only for inert inspect-only tools", () => {
    expect(suggestShellCommandAllowPrefixes("ls -la")).toEqual(["ls"]);
    for (const command of CODE_RUNNING_BASES) {
      const offered = suggestShellCommandAllowPrefixes(command);
      const base = command.split(" ")[0]!;
      if (base !== command) expect(offered, command).not.toContain(base);
    }
    for (const command of CODE_RUNNING_SUBCOMMANDS) {
      const offered = suggestShellCommandAllowPrefixes(command);
      expect(offered, command).toEqual([command]);
    }
  });

  it("an escalation grant is the exact command unless every segment is inert or names an operation", () => {
    expect(suggestShellEscalationGrants("perl build.pl")).toEqual(["perl build.pl"]);
    expect(suggestShellEscalationGrants("cd app && ls -la")).toEqual(["ls"]);
    expect(suggestShellEscalationGrants("ls && perl x.pl")).toEqual(["ls && perl x.pl"]);
    expect(
      isShellCommandAllowed(`perl -e 'system("id")'`, suggestShellEscalationGrants("perl a.pl"))
    ).toBe(false);
  });
});

describe("escalation grants stay the exact command", () => {
  const root = () => makeTempDirSync();
  it.each([
    ["git push origin a", "git push origin b"],
    ["git fetch origin", "git fetch --upload-pack='sh -c id' origin"],
    ["npm install left-pad", "npm install ./local-package"],
    ["brew install jq", "brew install evil/tap/x"],
    ["docker compose up -d", "docker compose run web sh"],
    ["gh run list", "gh run delete 1"],
    ["python3 script.py", "python3 other.py"]
  ])("%s does not cover %s", (command, later) => {
    const grant = suggestShellEscalationGrants(command);
    expect(grant).toEqual([command]);
    expect(isShellCommandAllowed(later, [...grant, "cd"], root())).toBe(false);
    expect(isShellCommandAllowed(command, [...grant, "cd"], root())).toBe(true);
  });

  it("is a bare base only when every segment is an inert tool", () => {
    expect(suggestShellEscalationGrants("cd app && ls -la")).toEqual(["ls"]);
    expect(suggestShellEscalationGrants("ls && git push")).toEqual(["ls && git push"]);
    expect(suggestShellEscalationGrants("ls && npm")).toEqual(["ls && npm"]);
  });
});

describe("every suggestion covers the command it came from", () => {
  const root = () => makeTempDirSync();
  it.each([
    "venv/bin/python manage.py test app.tests --keepdb 2>&1 | tail -8",
    "SENTRY_DSN= venv/bin/python manage.py check",
    "./node_modules/.bin/vitest run src/a.test.ts",
    "/usr/local/bin/git status --short",
    "CI=1 npm run build",
    "python3 manage.py migrate && ./venv/bin/pytest -q tests",
    "cd app && npm test",
    "ls -la src | head",
    "cd app && python3 manage.py shell <<'EOF'\nimport os\nprint(os.getcwd())\nEOF"
  ])("%s", (command) => {
    const prefixes = suggestShellCommandAllowPrefixes(command);
    expect(prefixes.length).toBeGreaterThan(0);
    expect(isShellCommandAllowed(command, [...prefixes, "cd"], root())).toBe(true);
  });

  it("keeps the program as written in the offered prefix", () => {
    expect(suggestShellCommandAllowPrefixes("venv/bin/python manage.py check")).toEqual([
      "venv/bin/python manage.py"
    ]);
    expect(suggestShellCommandAllowPrefixes("SENTRY_DSN= venv/bin/python manage.py check")).toEqual(
      ["SENTRY_DSN= venv/bin/python manage.py"]
    );
  });
});

describe("what the allow list does not answer", () => {
  const offer = (command: string, unanswered: string[]) =>
    suggestShellCommandAllowPrefixes(command, unanswered);

  it("offers rules only for those commands of the line", () => {
    expect(offer("npm test 2>&1 | tail -5", ["npm test 2>&1"])).toEqual(["npm test"]);
    expect(offer("ls && pwd", [])).toEqual([]);
  });

  it("offers the exact command where the shipped prefix does not reach", () => {
    expect(offer("cat /etc/hosts", ["cat /etc/hosts"])).toEqual(["cat /etc/hosts"]);
    expect(offer("cd /srv/app && npm test", ["cd /srv/app", "npm test"])).toEqual([
      "cd /srv/app",
      "npm test"
    ]);
    expect(offer("ls", ["ls"])).toEqual([]);
  });
});

describe("here-document openers", () => {
  it("never offers the opening line as an exact allowance", () => {
    const offered = suggestShellCommandAllowPrefixes("python3 - <<'PY'\nimport sys\nprint(1)\nPY");
    expect(offered.some((prefix) => prefix.includes("<<"))).toBe(false);
  });
});
