import { writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { endSessionState } from "../../utils/session-end.js";
import {
  clearOwnedResources,
  noteSettledShellCommand,
  ownedResourcesOfSession,
  type SettledShellCommand
} from "./session-owned-resources.js";

const SESSION = "session-a";
const OTHER = "session-b";

function settled(command: string, patch: Partial<SettledShellCommand> = {}): SettledShellCommand {
  return {
    command,
    status: "completed",
    exitCode: 0,
    origin: "exec",
    owner: { sessionId: SESSION },
    ...patch
  };
}

const names = (sessionId: string) =>
  ownedResourcesOfSession(sessionId).map((resource) => `${resource.kind}:${resource.name}`);

describe("session-owned resource ledger", () => {
  let dockerHost: string | undefined;
  beforeEach(() => {
    dockerHost = process.env.DOCKER_HOST;
    delete process.env.DOCKER_HOST;
  });
  afterEach(() => {
    clearOwnedResources(SESSION);
    clearOwnedResources(OTHER);
    if (dockerHost === undefined) delete process.env.DOCKER_HOST;
    else process.env.DOCKER_HOST = dockerHost;
  });

  it("records what a command created once it exited 0", () => {
    noteSettledShellCommand(settled("docker run -d --name fixture-db-1 postgres:16"));
    noteSettledShellCommand(settled("docker network create fixture-net"));
    expect(names(SESSION)).toEqual(["container:fixture-db-1", "network:fixture-net"]);
  });

  it("records every create of a successful && chain, in order", () => {
    noteSettledShellCommand(
      settled("docker network create fixture-net && docker run -d --name fixture-db-1 alpine")
    );
    expect(names(SESSION)).toEqual(["network:fixture-net", "container:fixture-db-1"]);
  });

  it.each([
    ["a failed exit", { exitCode: 1 }],
    ["a missing exit code", { exitCode: null }],
    ["a failed status", { status: "failed" }],
    ["a killed task", { status: "killed", exitCode: null }],
    ["the user's own terminal", { origin: "inspector" }],
    ["a task of no conversation", { owner: {} }]
  ])("records nothing for %s", (_label, patch) => {
    noteSettledShellCommand(settled("docker run -d --name fixture-db-1 alpine", patch));
    expect(names(SESSION)).toEqual([]);
  });

  it("records nothing from a command that is not a literal create", () => {
    for (const command of [
      "docker run alpine echo --name fixture-db-1",
      "docker run --name $NAME alpine",
      "bash -c 'docker run --name fixture-db-1 alpine'",
      "docker run --name fixture-db-1 alpine || true",
      "docker compose up -d"
    ]) {
      noteSettledShellCommand(settled(command));
    }
    expect(names(SESSION)).toEqual([]);
  });

  it("keeps each conversation's ledger apart", () => {
    noteSettledShellCommand(settled("docker run -d --name fixture-db-1 alpine"));
    expect(names(SESSION)).toEqual(["container:fixture-db-1"]);
    expect(names(OTHER)).toEqual([]);
  });

  it("forgets a container after a successful removal, not after a failed one", () => {
    noteSettledShellCommand(settled("docker run -d --name fixture-db-1 alpine"));
    noteSettledShellCommand(settled("docker rm -f fixture-db-1", { exitCode: 1 }));
    expect(names(SESSION)).toEqual(["container:fixture-db-1"]);
    noteSettledShellCommand(settled("docker rm -f fixture-db-1"));
    expect(names(SESSION)).toEqual([]);
  });

  it("keeps a container that was only stopped or killed", () => {
    noteSettledShellCommand(settled("docker run -d --name fixture-db-1 alpine"));
    noteSettledShellCommand(settled("docker stop fixture-db-1"));
    noteSettledShellCommand(settled("docker kill fixture-db-1"));
    expect(names(SESSION)).toEqual(["container:fixture-db-1"]);
  });

  it("forgets a network after `network rm`", () => {
    noteSettledShellCommand(settled("docker network create fixture-net"));
    noteSettledShellCommand(settled("docker network rm fixture-net"));
    expect(names(SESSION)).toEqual([]);
  });

  it("is gone when the conversation ends", () => {
    noteSettledShellCommand(settled("docker run -d --name fixture-db-1 alpine"));
    clearOwnedResources(SESSION);
    expect(names(SESSION)).toEqual([]);
  });

  it("is released by the shared session-end announcement", () => {
    noteSettledShellCommand(settled("docker run -d --name fixture-db-1 alpine"));
    noteSettledShellCommand(
      settled("docker run -d --name fixture-db-2 alpine", { owner: { sessionId: OTHER } })
    );
    endSessionState(SESSION);
    expect(names(SESSION)).toEqual([]);
    expect(names(OTHER)).toEqual(["container:fixture-db-2"]);
  });

  it("does not offer entries once the Docker context in force changed, whatever it points at", () => {
    const configDir = makeTempDirSync("mokun-docker-config-");
    const saved = { config: process.env.DOCKER_CONFIG, context: process.env.DOCKER_CONTEXT };
    try {
      process.env.DOCKER_CONFIG = configDir;
      delete process.env.DOCKER_CONTEXT;
      noteSettledShellCommand(settled("docker run -d --name fixture-db-1 alpine"));
      expect(names(SESSION)).toEqual(["container:fixture-db-1"]);
      writeFileSync(
        path.join(configDir, "config.json"),
        JSON.stringify({ currentContext: "fixture-remote" })
      );
      expect(names(SESSION)).toEqual([]);
      writeFileSync(path.join(configDir, "config.json"), "{}");
      expect(names(SESSION)).toEqual(["container:fixture-db-1"]);
      process.env.DOCKER_CONTEXT = "fixture-remote";
      expect(names(SESSION)).toEqual([]);
    } finally {
      for (const [key, value] of [
        ["DOCKER_CONFIG", saved.config],
        ["DOCKER_CONTEXT", saved.context]
      ] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it("records nothing for a chain that may have moved the engine, or a --rm container", () => {
    for (const command of [
      "export DOCKER_HOST=tcp://example.test:2375 && docker run -d --name fixture-db-1 alpine",
      "docker context use remote && docker run -d --name fixture-db-1 alpine",
      "FOO=1 && docker run -d --name fixture-db-1 alpine",
      "docker run -d --rm --name fixture-db-1 alpine"
    ]) {
      noteSettledShellCommand(settled(command));
    }
    expect(names(SESSION)).toEqual([]);
  });

  it("does not offer entries once the daemon in force is another one", () => {
    noteSettledShellCommand(settled("docker run -d --name fixture-db-1 alpine"));
    process.env.DOCKER_HOST = "tcp://example.test:2375";
    expect(names(SESSION)).toEqual([]);
    delete process.env.DOCKER_HOST;
    expect(names(SESSION)).toEqual(["container:fixture-db-1"]);
  });
});
