import { mkdirSync, realpathSync, symlinkSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { escalationOperationOf } from "./shell-escalation-operations.js";

const ROOT = "/work/project";
const operation = (command: string) => escalationOperationOf(command, ROOT);

describe("escalationOperationOf", () => {
  it.each([
    ["git fetch", "git fetch"],
    ["git fetch origin", "git fetch"],
    ["git fetch --all --prune --tags", "git fetch"],
    ["git fetch origin main --depth 1", "git fetch"],
    ["git fetch --depth=20 upstream", "git fetch"],
    ["git pull", "git pull"],
    ["git pull --rebase origin main", "git pull"],
    ["git pull --ff-only", "git pull"],
    ["gh auth status", "gh auth status"],
    ["gh pr view 42 --json title,state", "gh pr view"],
    ["gh pr checks --watch", "gh pr checks"],
    ["gh run view 9911 --log-failed | tail -40", "gh run view"],
    ["gh run list --limit 5 --workflow ci.yml", "gh run list"],
    ["gh issue list --state open --label bug", "gh issue list"],
    ["docker ps -a --format '{{.Names}}'", "docker ps"],
    ["docker compose up -d", "docker compose up"],
    ["docker compose up -d --build api worker", "docker compose up"],
    [
      "docker compose -f infra/compose.yml -p shop up --wait --wait-timeout 60",
      "docker compose up"
    ],
    ["docker compose up --scale worker=3 --pull missing", "docker compose up"],
    ["docker compose down --remove-orphans", "docker compose down"],
    ["docker compose logs --tail 100 api | grep -i error", "docker compose logs"],
    ["docker compose build --no-cache api", "docker compose build"],
    ["docker compose restart -t 5 api", "docker compose restart"],
    ["docker-compose ps", "docker-compose ps"],
    ["docker compose up -d 2>&1 | tail -20", "docker compose up"],
    ["git fetch origin 2>/dev/null", "git fetch"],
    ["gh pr checks 2>&1 | grep -iE 'fail|error' | head -5", "gh pr checks"],
    ["docker compose ps | wc -l", "docker compose ps"],
    ["cd app && docker compose up -d", "docker compose up"],
    ["cd /work/project/services && cd api && git fetch origin", "git fetch"]
  ])("reads `%s` as %s", (command, key) => {
    expect(operation(command)).toBe(key);
  });

  it.each([
    // Options and operands that run other code or change where the command reaches.
    "git fetch --upload-pack='touch /tmp/x' origin",
    "git fetch --upload-pack=evil origin",
    "git fetch https://example.test/acme/app.git",
    "git fetch git@example.test:acme/app.git",
    "git fetch ext::sh",
    "git fetch origin +refs/heads/*:refs/heads/*",
    "git fetch origin main:main",
    "git fetch -f origin",
    "git fetch --recurse-submodules",
    "git -c core.sshCommand=evil fetch origin",
    "git -C ../other fetch",
    "git pull --rebase=interactive",
    "git pull -s ours origin main",
    "git pull https://example.test/acme/app.git main",
    "git push origin main",
    "git push",
    // gh: anything that sends, changes or prints a secret.
    "gh auth status --show-token",
    "gh auth token",
    "gh api repos/acme/app/issues -f title=x",
    "gh pr create --fill",
    "gh pr merge 42",
    "gh pr checkout 42",
    "gh pr comment 42 --body hi",
    "gh run rerun 9911",
    "gh secret list",
    "gh repo clone acme/app",
    // docker: images run with options of their own, deletions, secrets.
    "docker run --rm -v /:/host alpine cat /host/etc/passwd",
    "docker exec web sh -c id",
    "docker inspect web",
    "docker rm -f web",
    "docker system prune -f",
    "docker -H tcp://example.test:2375 ps",
    "docker --context prod ps",
    "docker compose down -v",
    "docker compose down --volumes",
    "docker compose down --rmi all",
    "docker compose config",
    "docker compose run api sh",
    "docker compose exec api sh",
    "docker compose -f /etc/evil.yml up -d",
    "docker compose -f ../other/compose.yml up -d",
    "docker compose --project-directory /srv up -d",
    "docker compose up -d --renew-anon-volumes",
    "docker compose up --scale 'worker=3; id'",
    "docker compose build --build-arg TOKEN=x",
    "docker compose build --ssh default",
    "docker compose push",
    // Views that reach another project or leave the terminal.
    "gh pr view 42 -R other/secret-repo",
    "gh pr list --repo=other/secret-repo",
    "gh pr view https://example.test/acme/app/pull/1",
    "gh repo view other/secret-repo",
    "gh pr view 42 --web",
    "gh repo view --json name --jq env.HOME",
    "gh pr view 42 --json title -q .title",
    "gh pr list --template '{{.title}}'",
    "docker ps --host tcp://example.test:2375",
    "docker compose ps --context prod",
    "docker logs web",
    "docker top web",
    // Runners reach further unsandboxed than their sandbox option lists cover.
    "pytest tests -q",
    "xcodebuild -scheme App test",
    "xcodebuild -exportArchive -exportOptionsPlist x.plist",
    "dotnet test -p:PostBuildEvent=id",
    "mypy --install-types --non-interactive",
    "flake8 --install-hook git",
    "npm test",
    "npm install",
    "pip install requests",
    "make build",
    // Shapes the table never covers.
    "git fetch $REMOTE",
    'git fetch "$REMOTE"',
    "git fetch origin && git push",
    "git fetch origin; rm -rf dist",
    "git fetch origin > out.txt",
    "GIT_SSH_COMMAND=evil git fetch origin",
    "sudo git fetch",
    "/tmp/git fetch",
    "git fetch origin | sh",
    "git fetch origin | xargs rm",
    // A pipe stage reads standard input only: a file operand is read outside the sandbox.
    "git fetch | cat ~/.config/gh/hosts.yml",
    "git fetch | cat /etc/passwd",
    "git fetch | grep -r token ~",
    "git fetch | grep token ~/.npmrc",
    "git fetch | grep -f patterns.txt",
    "git fetch | head -5 ~/.zsh_history",
    "git fetch | tail -n 5 notes.txt",
    "git fetch | strings ~/Library/Keychains/login.keychain-db",
    "git fetch | sort -o out.txt",
    "git fetch | tee log.txt",
    "git fetch | jq . secrets.json",
    "git fetch 2> errors.txt",
    "git fetch > /dev/null/../x",
    "(git fetch)",
    "git fetch origin &",
    "cd .. && git fetch",
    "cd /tmp && docker compose up -d",
    "cd ~/other && git pull",
    "cd app; git fetch",
    "cd app || git fetch",
    "cd app"
  ])("keeps `%s` an exact command", (command) => {
    expect(operation(command)).toBeUndefined();
  });

  it("follows every leading cd through links before it believes the folder is inside", () => {
    const outer = realpathSync(makeTempDirSync("mokun-escalation-op-"));
    const root = path.join(outer, "project");
    mkdirSync(path.join(root, "app", "api"), { recursive: true });
    mkdirSync(path.join(outer, "other"));
    symlinkSync(path.join(outer, "other"), path.join(root, "out"));
    symlinkSync(path.join(outer, "other"), path.join(root, "app", "out"));
    const at = (command: string, cwd?: string) => escalationOperationOf(command, root, cwd);

    expect(at(`cd ${root}/app && git fetch`)).toBe("git fetch");
    expect(at("cd app && git fetch")).toBe("git fetch");
    expect(at("cd app && cd api && git fetch")).toBe("git fetch");
    expect(at("cd api && git fetch", path.join(root, "app"))).toBe("git fetch");
    expect(at("cd app/.. && git fetch")).toBe("git fetch");
    for (const command of [
      `cd ${root}/out && git fetch`,
      "cd out && git fetch",
      "cd ./out && git fetch",
      "cd out/. && git fetch",
      "cd app && cd out && git fetch",
      "cd out/.. && git fetch",
      "cd app/../.. && git fetch",
      `cd ${outer}/other && git fetch`
    ]) {
      expect(at(command), command).toBeUndefined();
    }
    // The same relative word from another start directory names another folder.
    expect(at("cd out && docker compose up -d", path.join(root, "app"))).toBeUndefined();
    // Without a root a folder cannot be placed.
    expect(escalationOperationOf("cd app && git fetch")).toBeUndefined();
  });
});
