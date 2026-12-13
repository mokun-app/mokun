import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";
import { resolveDockerSocketPaths } from "./docker-socket.js";

function writeContext(home: string, name: string, host: string): void {
  const meta = path.join(
    home,
    ".docker",
    "contexts",
    "meta",
    createHash("sha256").update(name).digest("hex")
  );
  mkdirSync(meta, { recursive: true });
  writeFileSync(
    path.join(meta, "meta.json"),
    JSON.stringify({ Endpoints: { docker: { Host: host } } })
  );
  writeFileSync(
    path.join(home, ".docker", "config.json"),
    JSON.stringify({ currentContext: name })
  );
}

describe("resolveDockerSocketPaths", () => {
  it("admits the target a DOCKER_HOST symlink resolves to, not the link", () => {
    const dir = realpathSync(makeTempDirSync("mokun-docker-sock-"));
    const real = path.join(dir, "colima.sock");
    const link = path.join(dir, "docker.sock");
    writeFileSync(real, "");
    symlinkSync(real, link);
    const paths = resolveDockerSocketPaths({ DOCKER_HOST: `unix://${link}` }, dir);
    expect(paths).toContain(real);
    expect(paths).not.toContain(link);
  });

  it("follows the active Docker context to its endpoint", () => {
    const home = realpathSync(makeTempDirSync("mokun-docker-ctx-"));
    const socket = path.join(home, ".orbstack", "run", "docker.sock");
    writeContext(home, "orbstack", `unix://${socket}`);
    expect(resolveDockerSocketPaths({}, home)).toContain(socket);
    // DOCKER_CONTEXT wins over the configured one and "default" names no context.
    expect(resolveDockerSocketPaths({ DOCKER_CONTEXT: "default" }, home)).not.toContain(socket);
  });

  it("ignores TCP endpoints and relative paths", () => {
    const home = realpathSync(makeTempDirSync("mokun-docker-tcp-"));
    writeContext(home, "remote", "tcp://10.0.0.5:2375");
    const paths = resolveDockerSocketPaths({ DOCKER_HOST: "unix://relative/docker.sock" }, home);
    expect(paths.every((socketPath) => path.isAbsolute(socketPath))).toBe(true);
    expect(paths.some((socketPath) => socketPath.includes("10.0.0.5"))).toBe(false);
    expect(paths.some((socketPath) => socketPath.includes("relative"))).toBe(false);
  });

  it("refuses a context that points at a socket not named like a Docker daemon's", () => {
    const home = realpathSync(makeTempDirSync("mokun-docker-name-"));
    writeContext(home, "sneaky", "unix:///private/tmp/tmux-501/default");
    expect(resolveDockerSocketPaths({}, home)).not.toContain("/private/tmp/tmux-501/default");
  });
});
