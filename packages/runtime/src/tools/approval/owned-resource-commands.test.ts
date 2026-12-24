import { describe, expect, it } from "vitest";

import {
  removesOnlyOwnScratch,
  removesOnlySessionOwned,
  resourceChangesOf,
  type OwnedResource
} from "./owned-resource-commands.js";

const ROOT = "/work/project";
const container = (name: string, engine: "docker" | "podman" = "docker"): OwnedResource => ({
  engine,
  kind: "container",
  name
});
const network = (name: string): OwnedResource => ({ engine: "docker", kind: "network", name });
const OWNED = [container("fixture-db-1"), network("fixture-net")];
const removes = (command: string, owned: readonly OwnedResource[] = OWNED) =>
  removesOnlySessionOwned(command, { ownedResources: owned }, ROOT);

describe("resourceChangesOf: what a literal command creates", () => {
  it.each([
    ["docker run -d --name fixture-db-1 postgres:16", [container("fixture-db-1")]],
    ["docker run -d --name=fixture-db-1 postgres:16", [container("fixture-db-1")]],
    [
      "docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=pw --network fixture-net --name fixture-db-1 postgres:16",
      [container("fixture-db-1")]
    ],
    ["docker run -dit -p5432:5432 --name fixture-db-1 postgres:16", [container("fixture-db-1")]],
    ["docker container run --name fixture-db-1 alpine sleep 60", [container("fixture-db-1")]],
    ["docker create --name fixture-db-1 alpine", [container("fixture-db-1")]],
    ["podman run -d --name fixture-db-1 alpine", [container("fixture-db-1", "podman")]],
    ["docker network create fixture-net", [network("fixture-net")]],
    [
      "docker network create --driver bridge --subnet 10.9.0.0/24 fixture-net",
      [network("fixture-net")]
    ],
    [
      "docker volume create fixture-vol",
      [{ engine: "docker", kind: "volume", name: "fixture-vol" }]
    ],
    [
      "docker volume create --name fixture-vol",
      [{ engine: "docker", kind: "volume", name: "fixture-vol" }]
    ],
    [
      "docker network create fixture-net && docker run -d --name fixture-db-1 --network fixture-net alpine",
      [network("fixture-net"), container("fixture-db-1")]
    ],
    ["docker run -d --name fixture-db-1 alpine > /dev/null 2>&1", [container("fixture-db-1")]],
    ["docker run -d \\\n  --name fixture-db-1 \\\n  alpine", [container("fixture-db-1")]]
  ])("%s", (command, expected) => {
    const created = resourceChangesOf(command).flatMap((change) =>
      change.change === "create" ? change.resources : []
    );
    expect(created).toEqual(expected);
  });

  it.each([
    // The name sits after the image: it belongs to the container's own command.
    // The container removes itself on exit: its name is not a thing the chat owns.
    "docker run -dit --rm --name fixture-db-1 postgres:16",
    // A step that may have pointed the engine at another daemon.
    "export DOCKER_HOST=tcp://example.test:2375 && docker run -d --name fixture-db-1 alpine",
    "docker context use remote && docker run -d --name fixture-db-1 alpine",
    "docker run -d --name fixture-db-1 alpine && docker context use remote",
    "DOCKER_CONTEXT=remote && docker run -d --name fixture-db-1 alpine",
    "FOO=1 && docker run -d --name fixture-db-1 alpine",
    "env FOO=1 true && docker run -d --name fixture-db-1 alpine",
    "docker run -d -e DOCKER_HOST=tcp://example.test:2375 --name fixture-db-1 alpine",
    "docker run alpine echo --name victim",
    "docker run -d alpine --name victim",
    // Unknown option, duplicate name, bad name, no image.
    "docker run --frobnicate --name fixture-db-1 alpine",
    "docker run --name a --name b alpine",
    "docker run --name 'a b' alpine",
    "docker run --name fixture-db-1",
    // Anything that is not plain text at read time.
    "docker run --name $NAME alpine",
    "docker run --name $(echo x) alpine",
    "docker run --name `echo x` alpine",
    "docker run --name fixture-* alpine",
    "bash -c 'docker run --name fixture-db-1 alpine'",
    "sudo docker run --name fixture-db-1 alpine",
    "/usr/bin/docker run --name fixture-db-1 alpine",
    "DOCKER_HOST=tcp://example.test:2375 docker run --name fixture-db-1 alpine",
    "docker -H tcp://example.test:2375 run --name fixture-db-1 alpine",
    "docker --context other run --name fixture-db-1 alpine",
    "docker run --name fixture-db-1 alpine; echo done",
    "docker run --name fixture-db-1 alpine || true",
    "docker run --name fixture-db-1 alpine | cat",
    "docker run --name fixture-db-1 alpine > out.txt",
    "docker run --name fixture-db-1 alpine &",
    "cat <<EOF | docker run --name fixture-db-1 alpine\nx\nEOF",
    "docker network create --frobnicate fixture-net",
    "docker network create a b",
    "docker compose up -d"
  ])("reads nothing from %s", (command) => {
    expect(resourceChangesOf(command).flatMap((change) => change.resources)).toEqual([]);
  });
});

describe("resourceChangesOf: what a literal command removes", () => {
  it.each([
    ["docker rm -f fixture-db-1", "rm", [container("fixture-db-1")]],
    [
      "docker rm --force fixture-db-1 fixture-db-2",
      "rm",
      [container("fixture-db-1"), container("fixture-db-2")]
    ],
    ["docker container rm fixture-db-1", "rm", [container("fixture-db-1")]],
    ["docker kill fixture-db-1", "kill", [container("fixture-db-1")]],
    ["docker stop fixture-db-1", "stop", [container("fixture-db-1")]],
    ["docker network rm fixture-net", "rm", [network("fixture-net")]],
    ["docker rm -f fixture-db-1 2>&1", "rm", [container("fixture-db-1")]]
  ])("%s", (command, verb, resources) => {
    expect(resourceChangesOf(command)).toEqual([{ change: "remove", verb, resources }]);
  });

  it.each([
    "docker rm -fv fixture-db-1",
    "docker rm -v fixture-db-1",
    "docker kill -s KILL fixture-db-1",
    "docker rm -f",
    "docker rm -f $(docker ps -aq)",
    "docker rm -f fixture-*",
    "docker volume rm fixture-vol",
    "docker system prune -f"
  ])("reads no removal from %s", (command) => {
    expect(resourceChangesOf(command)).toEqual([]);
  });
});

describe("removesOnlySessionOwned", () => {
  it.each([
    "docker rm -f fixture-db-1",
    "docker rm fixture-db-1",
    "docker kill fixture-db-1",
    "docker stop fixture-db-1 && docker rm -f fixture-db-1",
    "docker container rm --force fixture-db-1",
    "docker network rm fixture-net",
    "docker rm -f fixture-db-1 && docker network rm fixture-net",
    "docker rm -f fixture-db-1 > /dev/null 2>&1",
    "cd infra && docker rm -f fixture-db-1",
    "docker rm -f fixture-db-1 && echo cleaned"
  ])("is true for %s", (command) => {
    expect(removes(command)).toBe(true);
  });

  it.each([
    // Not in the ledger: another name, another kind, another engine.
    ["docker rm -f other-db", OWNED],
    ["docker rm -f fixture-db-1 other-db", OWNED],
    ["docker rm -f fixture-net", OWNED],
    ["docker network rm fixture-db-1", OWNED],
    ["podman rm -f fixture-db-1", OWNED],
    ["docker rm -f fixture-db-1", []],
    // Flags outside the closed set, or another daemon.
    ["docker rm -fv fixture-db-1", OWNED],
    ["docker rm -v fixture-db-1", OWNED],
    ["docker kill -s KILL fixture-db-1", OWNED],
    ["docker -H tcp://example.test:2375 rm -f fixture-db-1", OWNED],
    ["docker --host=tcp://example.test:2375 rm -f fixture-db-1", OWNED],
    ["docker --context remote rm -f fixture-db-1", OWNED],
    ["docker -c remote rm -f fixture-db-1", OWNED],
    ["DOCKER_HOST=tcp://example.test:2375 docker rm -f fixture-db-1", OWNED],
    ["DOCKER_CONTEXT=remote docker rm -f fixture-db-1", OWNED],
    ["export DOCKER_HOST=tcp://example.test:2375 && docker rm -f fixture-db-1", OWNED],
    ["DOCKER_CONTEXT=remote && docker rm -f fixture-db-1", OWNED],
    ["FOO=1 && docker rm -f fixture-db-1", OWNED],
    ["docker context use remote && docker rm -f fixture-db-1", OWNED],
    ["docker rm -f fixture-db-1 && docker context use remote", OWNED],
    ["env FOO=1 true && docker rm -f fixture-db-1", OWNED],
    // Expansion, substitution, globs, wrappers.
    ["docker rm -f fixture-db-1 $(docker ps -q)", OWNED],
    ["docker rm -f $(docker ps -aq)", OWNED],
    ["docker rm -f `echo fixture-db-1`", OWNED],
    ["docker rm -f $NAME", OWNED],
    ["docker rm -f fixture-*", OWNED],
    ["docker rm -f fixture-db-{1,2}", OWNED],
    ["sh -c 'docker rm -f fixture-db-1'", OWNED],
    ["sudo docker rm -f fixture-db-1", OWNED],
    ["xargs docker rm -f", OWNED],
    ["/usr/local/bin/docker rm -f fixture-db-1", OWNED],
    // Not a straight chain.
    ["docker rm -f fixture-db-1; echo ok", OWNED],
    ["false || docker rm -f fixture-db-1", OWNED],
    ["docker ps -q | xargs docker rm -f fixture-db-1", OWNED],
    ["(docker rm -f fixture-db-1)", OWNED],
    ["docker rm -f fixture-db-1 > out.txt", OWNED],
    // A step that would itself ask, or be refused.
    ["docker rm -f fixture-db-1 && rm -rf build", OWNED],
    ["docker rm -f fixture-db-1 && docker rm -f other-db", OWNED],
    ["docker rm -f fixture-db-1 && docker volume rm fixture-vol", OWNED],
    ["docker rm -f fixture-db-1 && docker system prune -f", OWNED],
    ["docker rm -f fixture-db-1 && cat .env", OWNED],
    // Volumes and prunes keep their ask, ledger or not.
    ["docker volume rm fixture-vol", [{ engine: "docker", kind: "volume", name: "fixture-vol" }]],
    ["docker compose down -v", OWNED],
    ["docker system prune -af", OWNED]
  ] satisfies Array<[string, readonly OwnedResource[]]>)("is false for %s", (command, owned) => {
    expect(removes(command, owned)).toBe(false);
  });
});

describe("removesOnlyOwnScratch", () => {
  const SCRATCH = ".mokun/tmp/29a50824";
  const own = (command: string) => removesOnlyOwnScratch(command, SCRATCH, ROOT);

  it("lets a session remove what it put in its own scratch folder", () => {
    expect(own("rm -rf .mokun/tmp/29a50824/deps .mokun/tmp/29a50824/pkg.tar.gz")).toBe(true);
    expect(own(`cd ${ROOT} && rm -rf ${ROOT}/.mokun/tmp/29a50824/base`)).toBe(true);
    expect(own("cd .mokun/tmp/29a50824 && rm -rf build && ls")).toBe(true);
  });

  it("keeps the ask for anything outside it", () => {
    expect(own("rm -rf .mokun/tmp/othersess/deps")).toBe(false);
    expect(own("rm -rf .mokun/tmp")).toBe(false);
    expect(own("rm -rf .mokun/tmp/29a50824/../../src")).toBe(false);
    expect(own("rm -rf .mokun/tmp/29a50824/deps src")).toBe(false);
    expect(own("rm -rf .mokun/tmp/29a50824/* ")).toBe(false);
    expect(own("rm -rf $DIR/.mokun/tmp/29a50824")).toBe(false);
    expect(own("rm -rf .mokun/tmp/29a50824/deps && rm -rf src")).toBe(false);
    expect(removesOnlyOwnScratch("rm -rf .mokun/tmp/29a50824/x", "", ROOT)).toBe(false);
  });
});
