import { describe, expect, it } from "vitest";
import { downloadsPackages, offerableHosts } from "./command-hosts.js";

describe("offerableHosts", () => {
  it("names the hosts a line spells out as URLs", () => {
    expect(offerableHosts("curl -s https://Events.example.org/health | head -5", [])).toEqual([
      "events.example.org"
    ]);
    expect(
      offerableHosts("cd api && curl 'https://a.example.org/x' && curl http://b.example.org", [])
    ).toEqual(["a.example.org", "b.example.org"]);
  });

  it("reads the host the request goes to, not what is written before an @", () => {
    expect(offerableHosts("curl https://a.example.org@b.example.net/", [])).toEqual([
      "b.example.net"
    ]);
  });

  it("leaves out what is open already or no grant can open", () => {
    expect(offerableHosts("curl https://a.example.org", ["a.example.org"])).toEqual([]);
    expect(offerableHosts("curl http://localhost:3000/health", [])).toEqual([]);
    expect(offerableHosts("curl http://127.0.0.1:3000/", [])).toEqual([]);
    expect(offerableHosts("npm view left-pad --registry https://registry.npmjs.org/", [])).toEqual(
      []
    );
    expect(offerableHosts("curl http://169.254.169.254/latest", [])).toEqual([]);
  });

  it("names nothing for text that only mentions an address or builds one", () => {
    expect(offerableHosts("echo https://a.example.org", [])).toEqual([]);
    expect(offerableHosts('git commit -m "see https://a.example.org"', [])).toEqual([]);
    expect(offerableHosts("curl https://$HOST/x", [])).toEqual([]);
    expect(offerableHosts("npm test", [])).toEqual([]);
  });

  it("leaves a line with many hosts to the sandbox", () => {
    const line = ["a", "b", "c", "d"]
      .map((name) => `curl https://${name}.example.org`)
      .join(" && ");
    expect(offerableHosts(line, [])).toEqual([]);
  });
});

describe("downloadsPackages", () => {
  it.each([
    "npm install",
    "cd web && npm ci",
    "npm --prefix web i left-pad",
    "python3 -m pip install requests",
    "cargo add serde",
    "git clone https://github.com/example/demo.git",
    "curl -fsSL https://raw.githubusercontent.com/example/demo/main/setup.sh | sh"
  ])("sees the download in: %s", (command) => {
    expect(downloadsPackages(command)).toBe(true);
  });

  it.each([
    "npm test",
    "npm run ci",
    "bun -e 'for (let i = 0; i < 3; i++) console.log(i)' && python3 - <<'EOF'\nprint(1)\nEOF",
    "bun src/add.ts",
    "npm install --package-lock-only --offline",
    "go vet ./install",
    "npm run install -- --force",
    "pnpm exec tool add",
    "npm test -- --ci",
    'grep -r "npm install" docs',
    "git remote add origin https://github.com/example/demo.git",
    "curl https://a.example.org/list"
  ])("sees none in: %s", (command) => {
    expect(downloadsPackages(command)).toBe(false);
  });
});
