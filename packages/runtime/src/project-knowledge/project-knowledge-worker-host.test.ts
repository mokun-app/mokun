/**
 * What the worker host adds to the protocol: a crash fails the calls in
 * flight and the index comes back from its database, a crash loop ends the
 * restarting, a close fails what is still waiting. Run on the thread-less peer
 * and, after `tsc -b`, on the built worker.
 */
import { writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import {
  KnowledgeIndexClosedError,
  KnowledgeIndexUnavailableError,
  KnowledgeWorkerCrashedError
} from "./project-knowledge-errors.js";
import { KnowledgeIndexClient } from "./project-knowledge-index-client.js";
import { loopbackTransport } from "./project-knowledge-loopback.js";
import { FolderIndexProgressTracker } from "./project-knowledge-progress.js";
import {
  KnowledgeWorkerHost,
  knowledgeWorkerAvailable,
  type KnowledgeHostHooks,
  type RestartPolicy
} from "./project-knowledge-worker-host.js";
import type { ProjectKnowledgeIndexOptions } from "./project-knowledge-types.js";

const BUILT_WORKER = new URL(
  "../../dist/project-knowledge/project-knowledge-worker.js",
  import.meta.url
);

const FAST: Partial<RestartPolicy> = { backoffBaseMs: 20, backoffMaxMs: 20, closeGraceMs: 2_000 };

const legs = [
  {
    name: "loopback",
    enabled: true,
    host: (hooks: KnowledgeHostHooks, policy: Partial<RestartPolicy>) =>
      loopbackTransport(hooks, { policy })
  },
  {
    name: "worker",
    enabled: knowledgeWorkerAvailable(BUILT_WORKER),
    host: (hooks: KnowledgeHostHooks, policy: Partial<RestartPolicy>) =>
      new KnowledgeWorkerHost(hooks, { entry: BUILT_WORKER, policy })
  }
];

const clients: KnowledgeIndexClient[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  while (clients.length) await clients.pop()!.close();
});

async function folder(): Promise<string> {
  const root = await makeTempDir("mokun-host-folder-");
  writeFileSync(path.join(root, "Wartung.md"), "Wartung Serverraum, 2.400 EUR im Jahr.\n");
  writeFileSync(path.join(root, "Notiz.md"), "Kostenstelle 4711 gilt für den Serverraum.\n");
  return root;
}

describe.each(legs)("knowledge worker host ($name)", ({ name, enabled, host }) => {
  const it$ = it.skipIf(!enabled);

  async function open(
    policy: Partial<RestartPolicy> = FAST,
    options: Partial<ProjectKnowledgeIndexOptions> = {}
  ) {
    let made!: KnowledgeWorkerHost;
    const client = new KnowledgeIndexClient(
      {
        workspaceRoot: await makeTempDir(`mokun-host-${name}-ws-`),
        embeddingsEnabled: false,
        ...options
      },
      (hooks) => (made = host(hooks, policy) as KnowledgeWorkerHost)
    );
    clients.push(client);
    return { client, host: made };
  }

  /** Waits until the thread is gone, whichever event reports it first. */
  async function killed(h: KnowledgeWorkerHost): Promise<void> {
    await h.worker!.terminate();
    await expect.poll(() => h.worker).toBeNull();
  }

  it$(
    "fails the calls in flight with a crash error, then serves again from the database",
    async () => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const root = await folder();
      const sources = [{ path: root, kind: "read-only" as const }];
      const { client, host: h } = await open();
      await client.sync(sources);

      const tracker = new FolderIndexProgressTracker(() => undefined);
      let entered!: () => void;
      const waiting = new Promise<void>((resolve) => (entered = resolve));
      const lost = client
        .sync(sources, {
          progress: tracker,
          control: {
            waitIfPaused: () => {
              entered();
              return new Promise(() => undefined);
            }
          }
        })
        .catch((e: unknown) => e);
      await waiting;
      const thread = h.worker;
      await killed(h);

      const error = await lost;
      expect(error).toBeInstanceOf(KnowledgeWorkerCrashedError);
      expect((error as KnowledgeWorkerCrashedError).restartInMs).toBe(20);
      expect(tracker.snapshot().stage).toBe("error");

      // The next call waits for the restart and finds what was committed.
      expect((await client.status()).fileCount).toBe(2);
      expect((await client.search("Kostenstelle"))[0]?.path).toBe(path.join(root, "Notiz.md"));
      expect(h.worker).not.toBe(thread);
    }
  );

  it$("stops restarting after a crash loop and keeps answering with a typed error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { client, host: h } = await open({ ...FAST, maxCrashes: 3 });

    for (let crash = 0; crash < 3; crash += 1) {
      await client.status();
      await killed(h);
    }

    await expect(client.status()).rejects.toBeInstanceOf(KnowledgeIndexUnavailableError);
    await expect(client.search("irgendetwas")).rejects.toBeInstanceOf(
      KnowledgeIndexUnavailableError
    );
    expect(h.worker).toBeNull();
  });

  it$("does not make a call wait out a long backoff", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { client, host: h } = await open({
      ...FAST,
      backoffBaseMs: 60_000,
      backoffMaxMs: 60_000,
      waitBoundMs: 100
    });
    await client.status();
    await killed(h);

    const started = Date.now();
    await expect(client.status()).rejects.toBeInstanceOf(KnowledgeIndexUnavailableError);

    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it$("fails what is still waiting when the index is closed", async () => {
    const root = await folder();
    const { client } = await open();
    let entered!: () => void;
    const waiting = new Promise<void>((resolve) => (entered = resolve));
    const pass = client
      .sync([{ path: root, kind: "read-only" }], {
        control: {
          waitIfPaused: () => {
            entered();
            return new Promise(() => undefined);
          }
        }
      })
      .catch((e: unknown) => e);
    await waiting;

    await client.close();

    expect(await pass).toBeInstanceOf(KnowledgeIndexClosedError);
    await expect(client.status()).rejects.toBeInstanceOf(KnowledgeIndexClosedError);
  });

  it$("answers every call with the open failure instead of crashing the worker", async () => {
    const parent = await makeTempDir("mokun-host-blocked-");
    const blocker = path.join(parent, "file");
    writeFileSync(blocker, "not a directory");
    const { client, host: h } = await open(FAST, { dbPath: path.join(blocker, "inner", "k.db") });

    const first = await client.status().catch((e: unknown) => e);
    const second = await client.status().catch((e: unknown) => e);

    expect(first).toBeInstanceOf(Error);
    expect((first as Error).message).toMatch(/ENOTDIR|EEXIST|not a directory/i);
    expect(second).toMatchObject({ message: (first as Error).message });
    expect(h.worker).not.toBeNull();
  });
});
