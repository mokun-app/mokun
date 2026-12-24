import { afterEach, describe, expect, it, vi } from "vitest";

import { looksLikePolicyBlockContent } from "../../../tool-result/tool-result-outcome.js";
import {
  SHELL_POLICY_CHECKS,
  guardShellPackagePolicies,
  guardShellStdinPackagePolicies
} from "./shell-policies.js";

afterEach(() => {
  vi.unstubAllEnvs();
});

const REFUSED = [
  "npm install",
  "npm ci",
  "npm i lodash@4.17.21",
  "pnpm add left-pad",
  "yarn add left-pad",
  "yarn",
  "yarn install",
  "yarn workspace a add x",
  "env CI=1 npm i",
  "corepack pnpm install",
  "npm --prefix app install",
  "npm -w a install",
  "pnpm -C app install",
  "pnpm --filter a add x",
  "npm it",
  "npm install-test",
  "npm rebuild",
  "bun install",
  "cd app && npm install --save-dev vitest",
  "FOO=1 npm ci --prefer-offline"
];

const ALLOWED = [
  "npm install --ignore-scripts",
  "npm ci --ignore-scripts",
  "npm --prefix app install --ignore-scripts",
  "yarn --ignore-scripts",
  "npm test",
  "npm run install-hooks",
  "npm run add",
  "yarn --version",
  "yarn run build",
  "pnpm --filter a test",
  "git commit -m 'docs: npm install first'",
  "pip install requests",
  "npx create-vite@latest app"
];

describe("npmIgnoreScripts mode", () => {
  it("is the only entry of the table", () => {
    expect(SHELL_POLICY_CHECKS.map((check) => check.id)).toEqual(["npm_ignore_scripts"]);
  });

  it("refuses a Node install without --ignore-scripts, with a marked refusal", () => {
    vi.stubEnv("MOKUN_NPM_IGNORE_SCRIPTS", "1");
    for (const command of REFUSED) {
      const { blocked } = guardShellPackagePolicies(command);
      expect(blocked, command).not.toBeNull();
      expect(looksLikePolicyBlockContent(blocked ?? ""), command).toBe(true);
    }
  });

  it("lets everything else run", () => {
    vi.stubEnv("MOKUN_NPM_IGNORE_SCRIPTS", "1");
    for (const command of ALLOWED) {
      expect(guardShellPackagePolicies(command).blocked, command).toBeNull();
    }
  });

  it("is off unless the setting is on", () => {
    vi.stubEnv("MOKUN_NPM_IGNORE_SCRIPTS", "");
    for (const command of REFUSED) {
      expect(guardShellPackagePolicies(command).blocked, command).toBeNull();
    }
  });

  it("checks every line of a stdin payload", () => {
    vi.stubEnv("MOKUN_NPM_IGNORE_SCRIPTS", "1");
    expect(guardShellStdinPackagePolicies("echo ready\nnpm install\n").blocked).not.toBeNull();
    expect(guardShellStdinPackagePolicies("y\n\nmy-project\n").blocked).toBeNull();
  });
});
