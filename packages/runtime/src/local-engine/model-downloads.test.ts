import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ModelDownload } from "./download-notes.js";
import type { GgufFile } from "./gguf-files.js";
import {
  ModelDownloads,
  remainingSeconds,
  type DownloadState,
  type ModelDownloadsOptions
} from "./model-downloads.js";

const REPO = "acme/Finch-4B-GGUF";
const WEIGHTS = Buffer.from("weights ".repeat(4_000));
const TABLE = Buffer.from("table ".repeat(3_000));

const fileOf = (name: string, bytes: Buffer): GgufFile => ({
  path: name,
  size: bytes.length,
  sha256: createHash("sha256").update(bytes).digest("hex")
});
const download = (id: string, files: GgufFile[]): ModelDownload => ({
  id: `${REPO}:${id}`,
  repo: REPO,
  commit: "c0ffee",
  files
});

/** The hub: serves files by name, honours ranges, and can end a connection early. */
function hub(files: Record<string, Buffer>) {
  const world = {
    cutAfter: undefined as number | undefined,
    ranges: [] as (string | null)[],
    hold: undefined as Promise<void> | undefined,
    fetch: async (url: string, init?: RequestInit): Promise<Response> => {
      const range = new Headers(init?.headers).get("range");
      world.ranges.push(range);
      const bytes = files[decodeURIComponent(url.split("/resolve/c0ffee/")[1] ?? "")];
      if (!bytes) return new Response(null, { status: 404 });
      const from = Number(/bytes=(\d+)-/.exec(range ?? "")?.[1] ?? 0);
      const rest = bytes.subarray(from);
      const cut = world.cutAfter;
      const { hold } = world;
      world.cutAfter = undefined;
      const body = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(new Uint8Array(cut === undefined ? rest : rest.subarray(0, cut)));
          init?.signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
          await hold;
          if (init?.signal?.aborted) return;
          if (cut === undefined) controller.close();
          // An error drops what the reader has not taken yet, so it comes a moment later.
          else setTimeout(() => controller.error(new Error("connection lost")), 20);
        }
      });
      return Promise.resolve(new Response(body, { status: range ? 206 : 200 }));
    }
  };
  return world;
}

let dir: string;
let states: DownloadState[];
let open: ModelDownloads[];

function downloads(options: ModelDownloadsOptions): ModelDownloads {
  const made = new ModelDownloads(dir, (next) => (states = next), {
    retryMs: 1,
    freeBytes: () => Promise.resolve(1e12),
    ...options
  });
  open.push(made);
  return made;
}
const at = (name: string) => path.join(dir, REPO, name);
const finished = () => vi.waitFor(() => expect(states).toEqual([]));
const phase = (wanted: DownloadState["phase"]) =>
  vi.waitFor(() => expect(states[0]?.phase).toBe(wanted));

beforeEach(async () => {
  dir = await makeTempDir("model-downloads-");
  states = [{ id: "none yet", phase: "waiting", bytes: 0, totalBytes: 0 }];
  open = [];
});
afterEach(async () => {
  await Promise.all(open.map((made) => made.close()));
});

describe("ModelDownloads", () => {
  it("fetches every file of a version and gives it its name only when whole", async () => {
    const server = hub({ "Q4/a.gguf": WEIGHTS, "mmproj.gguf": TABLE });
    downloads(server).start(
      download("Q4", [fileOf("mmproj.gguf", TABLE), fileOf("Q4/a.gguf", WEIGHTS)])
    );
    await finished();
    expect(await readFile(at("Q4/a.gguf"))).toEqual(WEIGHTS);
    expect(await readFile(at("mmproj.gguf"))).toEqual(TABLE);
  });

  it("uses the sign-in for a gated model only", async () => {
    const open = hub({ "a.gguf": WEIGHTS });
    const signedIn = hub({ "b.gguf": TABLE });
    const made = downloads({ fetch: open.fetch, signedInFetch: signedIn.fetch });
    made.start(download("Q4", [fileOf("a.gguf", WEIGHTS)]));
    made.start({ ...download("Q8", [fileOf("b.gguf", TABLE)]), gated: true });
    await finished();
    expect([open.ranges.length, signedIn.ranges.length]).toEqual([1, 1]);
    expect(await readFile(at("b.gguf"))).toEqual(TABLE);
  });

  it("goes on where the connection broke", async () => {
    const server = hub({ "a.gguf": WEIGHTS });
    server.cutAfter = 19_200;
    downloads(server).start(download("Q4", [fileOf("a.gguf", WEIGHTS)]));
    await finished();
    expect(server.ranges).toEqual([null, "bytes=19200-"]);
    expect(await readFile(at("a.gguf"))).toEqual(WEIGHTS);
  });

  it("goes on by itself after a restart, from what is on the drive", async () => {
    const server = hub({ "a.gguf": WEIGHTS });
    server.cutAfter = 19_200;
    server.hold = new Promise(() => undefined);
    const first = downloads(server);
    first.start(download("Q4", [fileOf("a.gguf", WEIGHTS)]));
    await vi.waitFor(async () => expect((await stat(at("a.gguf.part"))).size).toBe(19_200));
    await first.close();

    server.hold = undefined;
    downloads(server);
    await finished();
    expect(server.ranges.at(-1)).toBe("bytes=19200-");
    expect(await readFile(at("a.gguf"))).toEqual(WEIGHTS);
  });

  it("keeps nothing of a file that is not the announced one", async () => {
    const wrong = Buffer.from(WEIGHTS);
    wrong[5] = 0;
    downloads(hub({ "a.gguf": wrong })).start(download("Q4", [fileOf("a.gguf", WEIGHTS)]));
    await phase("failed");
    expect(states[0]?.failure).toBe("damaged");
    await expect(stat(at("a.gguf"))).rejects.toThrow();
    await expect(stat(at("a.gguf.part"))).rejects.toThrow();
  });

  it("fetches a file two versions share only once", async () => {
    const server = hub({ "Q4/a.gguf": WEIGHTS, "Q4/t.gguf": TABLE, "Q6/t.gguf": TABLE });
    const queue = downloads(server);
    queue.start(download("Q4", [fileOf("Q4/t.gguf", TABLE), fileOf("Q4/a.gguf", WEIGHTS)]));
    queue.start(download("Q6", [fileOf("Q6/t.gguf", TABLE)]));
    await finished();
    expect(server.ranges).toHaveLength(2);
    expect(await readFile(at("Q6/t.gguf"))).toEqual(TABLE);
  });

  it("says how much room is missing before it begins", async () => {
    const server = hub({ "a.gguf": WEIGHTS });
    downloads({ ...server, freeBytes: () => Promise.resolve(2 * 1024 ** 3) }).start(
      download("Q4", [fileOf("a.gguf", WEIGHTS)])
    );
    await phase("failed");
    expect(states[0]).toMatchObject({ failure: "disk-full", missingBytes: WEIGHTS.length });
    expect(server.ranges).toEqual([]);
  });

  it("pauses, and forgets everything when cancelled", async () => {
    const server = hub({ "a.gguf": WEIGHTS });
    server.cutAfter = 19_200;
    server.hold = new Promise(() => undefined);
    const queue = downloads(server);
    queue.start(download("Q4", [fileOf("a.gguf", WEIGHTS)]));
    await vi.waitFor(async () => expect((await stat(at("a.gguf.part"))).size).toBe(19_200));
    queue.pause(`${REPO}:Q4`);
    expect(states[0]?.phase).toBe("paused");
    await queue.cancel(`${REPO}:Q4`);
    expect(states).toEqual([]);
    await expect(stat(at("a.gguf.part"))).rejects.toThrow();
    expect(downloads(server).states()).toEqual([]);
  });

  it("leaves what the user paused alone after a restart", async () => {
    const server = hub({ "a.gguf": WEIGHTS });
    server.hold = new Promise(() => undefined);
    const first = downloads(server);
    first.start(download("Q4", [fileOf("a.gguf", WEIGHTS)]));
    await phase("running");
    first.pause(`${REPO}:Q4`);
    await first.close();
    const asked = server.ranges.length;

    server.hold = undefined;
    const second = downloads(server);
    expect(second.states()).toMatchObject([{ id: `${REPO}:Q4`, phase: "paused" }]);
    expect(server.ranges).toHaveLength(asked);
    second.resume(`${REPO}:Q4`);
    await finished();
    expect(await readFile(at("a.gguf"))).toEqual(WEIGHTS);
  });

  it("deletes the files that were whole already, and keeps what another version needs", async () => {
    const parts = ["a-Q8_0-00001-of-00002.gguf", "a-Q8_0-00002-of-00002.gguf"];
    const whole = ["mmproj-F16.gguf", parts[0]!];
    const cancelled = async () => {
      const server = hub({ [whole[0]!]: TABLE, [parts[0]!]: WEIGHTS });
      const queue = downloads(server);
      queue.start(
        download("Q8_0", [
          fileOf(whole[0]!, TABLE),
          fileOf(parts[0]!, WEIGHTS),
          fileOf(parts[1]!, Buffer.from(WEIGHTS).reverse())
        ])
      );
      await phase("failed");
      expect((await stat(at(parts[0]!))).size).toBe(WEIGHTS.length);
      await queue.cancel(`${REPO}:Q8_0`);
    };
    await cancelled();
    await expect(stat(path.join(dir, REPO))).rejects.toThrow();

    await mkdir(path.join(dir, REPO), { recursive: true });
    await writeFile(at("a-Q4_0.gguf"), WEIGHTS);
    await cancelled();
    await expect(stat(at(parts[0]!))).rejects.toThrow();
    expect((await stat(at(whole[0]!))).size).toBe(TABLE.length);
    expect((await stat(at("a-Q4_0.gguf"))).size).toBe(WEIGHTS.length);
  });

  it("leaves the shared file alone that another download is writing", async () => {
    const server = hub({ "mmproj.gguf": TABLE, "a.gguf": WEIGHTS });
    server.cutAfter = 6_000;
    let goOn = () => undefined as void;
    server.hold = new Promise((resolve) => (goOn = resolve));
    const queue = downloads(server);
    const eyes = fileOf("mmproj.gguf", TABLE);
    queue.start(download("Q4", [eyes, fileOf("a.gguf", WEIGHTS)]));
    queue.start(download("Q8", [eyes, fileOf("b.gguf", WEIGHTS)]));
    await vi.waitFor(async () => expect((await stat(at("mmproj.gguf.part"))).size).toBe(6_000));
    await queue.cancel(`${REPO}:Q8`);
    expect((await stat(at("mmproj.gguf.part"))).size).toBe(6_000);
    server.hold = undefined;
    goOn();
    await finished();
    expect(await readFile(at("mmproj.gguf"))).toEqual(TABLE);
  });

  it("fetches a file anew when the one there only has its size", async () => {
    await mkdir(path.join(dir, REPO), { recursive: true });
    await writeFile(at("mmproj.gguf"), Buffer.from(TABLE).reverse());
    await writeFile(at("a.gguf"), WEIGHTS);
    const server = hub({ "mmproj.gguf": TABLE, "a.gguf": WEIGHTS });
    downloads(server).start(
      download("Q4", [fileOf("mmproj.gguf", TABLE), fileOf("a.gguf", WEIGHTS)])
    );
    await finished();
    expect(await readFile(at("mmproj.gguf"))).toEqual(TABLE);
    expect(server.ranges).toHaveLength(1);
  });

  it("gives up with a reason when the hub stays silent or has no such file", async () => {
    const queue = downloads({ fetch: () => Promise.reject(new TypeError("offline")) });
    queue.start(download("Q4", [fileOf("a.gguf", WEIGHTS)]));
    await phase("failed");
    expect(states[0]?.failure).toBe("unreachable");
    const other = downloads(hub({}));
    other.start(download("Q8", [fileOf("a.gguf", WEIGHTS)]));
    await vi.waitFor(() => expect(states.at(-1)?.failure).toBe("gone"));
  });

  it("writes only below the repository's folder, whatever a listing or the notes say", async () => {
    await mkdir(dir, { recursive: true });
    const bytes = { "../../../escaped.gguf": WEIGHTS };
    const queue = downloads(hub(bytes));
    queue.start(download("Q4", [fileOf("../../../escaped.gguf", WEIGHTS)]));
    await phase("failed");
    await expect(stat(path.resolve(at("../../../escaped.gguf")))).rejects.toThrow();

    await writeFile(path.join(dir, ".mokun.json"), '{"schemaVersion":1,"data":{"downloads":[7]}}');
    expect(downloads(hub({})).states()).toEqual([]);

    const outside = { ...download("Q4", [fileOf("a.gguf", WEIGHTS)]), repo: "../.." };
    const notes = { downloads: [outside], paused: [outside.id], hashes: {} };
    await writeFile(
      path.join(dir, ".mokun.json"),
      JSON.stringify({ schemaVersion: 1, data: notes })
    );
    expect(downloads(hub({})).states()).toEqual([]);
  });
});

describe("remainingSeconds", () => {
  it("tells the time at the current speed, and nothing before it is known", () => {
    expect(remainingSeconds([], 1_000)).toBeUndefined();
    const start = { at: 0, bytes: 0 };
    expect(remainingSeconds([start, { at: 1_000, bytes: 100 }], 1_000)).toBeUndefined();
    expect(remainingSeconds([start, { at: 4_000, bytes: 200 }], 1_000)).toBe(16);
    expect(remainingSeconds([start, { at: 9_000, bytes: 0 }], 1_000)).toBeUndefined();
  });
});
