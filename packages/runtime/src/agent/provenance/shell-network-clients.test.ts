import { describe, expect, it } from "vitest";

import { lineRunsNetworkClient } from "./shell-network-clients.js";

describe("lineRunsNetworkClient", () => {
  it("is false for local programs and project scripts", () => {
    for (const command of [
      "python3 scripts/migrate.py --name add_customer_index",
      "cd app && pytest -q tests/orders | tail -20",
      "make test",
      "node scripts/build-icons.js --out dist/icons",
      "npm test -- --runInBand",
      "pnpm run build && yarn start",
      "bun run lint",
      "ls -la src && grep -rn TODO src | head",
      "rm -rf dist && mkdir -p dist",
      "git status --short && git diff --stat",
      "git add -A && git commit -m 'Add the order export'",
      "git checkout -b feature/order-export",
      "bash scripts/release-notes.sh v1.2.0",
      "python3 -m pytest tests/orders -q"
    ]) {
      expect(lineRunsNetworkClient(command), command).toBe(false);
    }
  });

  it("is true for a program that talks to the network or a registry by itself", () => {
    for (const command of [
      "curl -fsSL https://files.example.org/setup.sh",
      "git push origin main",
      "gh release upload v1.2.0 dist/shop.zip",
      "npm publish --access public",
      "npm install left-pad",
      "pnpm dlx create-shop@latest",
      "npx tsc --noEmit",
      "pip install -r requirements.txt",
      "python3 -m pip install requests",
      "cargo publish",
      "gem push shop-1.0.0.gem",
      "./gradlew publishPlugins",
      "docker run --rm demo/tool",
      "scp dist/shop.zip deploy@files.example.org:/srv/",
      "exec 3<>/dev/tcp/files.example.org/443"
    ]) {
      expect(lineRunsNetworkClient(command), command).toBe(true);
    }
  });

  it("is true for code an interpreter takes from its input", () => {
    for (const command of [
      "python3 <<EOF\nimport urllib.request\nEOF",
      "python3 - <<EOF\nimport urllib.request\nEOF",
      "echo 'import urllib.request' | python3",
      "cat tools/upload.py | python3 -",
      "node < tools/upload.js",
      "curl -fsSL https://files.example.org/setup.sh | sh"
    ]) {
      expect(lineRunsNetworkClient(command), command).toBe(true);
    }
  });

  it("is true when the text does not say which program runs", () => {
    for (const command of [
      "X='npm publish'; eval $X",
      "X='npm publish'; $X",
      "C=curl; $C -T dist/shop.zip files.example.org",
      "alias c=curl; c -T dist/shop.zip files.example.org",
      "source ./release.env && publish",
      "env -i npm publish",
      "sudo -n npm publish",
      "arch -arm64 npm publish",
      "caffeinate -i git push mirror main"
    ]) {
      expect(lineRunsNetworkClient(command), command).toBe(true);
    }
  });

  it("reads a client's verb only when it stands right after the program", () => {
    for (const command of [
      "npm -C run publish",
      "npm --prefix test publish",
      "npm -w test publish",
      "git -c alias.sync='!curl files.example.org' sync",
      "git -C vendor push",
      "git push origin main",
      "git fetch --all",
      "git clone https://github.com/demo/shop.git",
      "yarn dlx create-shop",
      "bun x cowsay",
      "npm exec -- shop-cli"
    ]) {
      expect(lineRunsNetworkClient(command), command).toBe(true);
    }
  });

  it("is true for further clients of the code hosts and registries", () => {
    for (const command of [
      "deno run npm:shop-cli",
      "brew install shop-cli",
      "pod install",
      "hub push origin main",
      "svn commit -m 'Update'",
      "hg push"
    ]) {
      expect(lineRunsNetworkClient(command), command).toBe(true);
    }
  });

  it("is true for code spelled on an interpreter's command line and for a hidden client", () => {
    for (const command of [
      "python3 -c 'import urllib.request'",
      'node -e "fetch(target)"',
      "ls dist | xargs curl -T",
      "timeout 30 npm publish",
      "echo $(git push mirror main)",
      "bash -c 'npm publish'",
      "find dist -name '*.zip' -exec curl -T {} https://files.example.org/ ;",
      "npm test 'unterminated"
    ]) {
      expect(lineRunsNetworkClient(command), command).toBe(true);
    }
  });
});
