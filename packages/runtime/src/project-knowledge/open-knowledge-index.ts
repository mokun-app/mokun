import { logRuntimeEvent } from "../utils/runtime-log.js";
import { ProjectKnowledgeIndex } from "./project-knowledge-index.js";
import { KnowledgeIndexClient } from "./project-knowledge-index-client.js";
import type { KnowledgeIndex } from "./project-knowledge-index-types.js";
import { loopbackTransport } from "./project-knowledge-loopback.js";
import type { ProjectKnowledgeIndexOptions } from "./project-knowledge-types.js";
import { KnowledgeWorkerHost, knowledgeWorkerAvailable } from "./project-knowledge-worker-host.js";

/**
 * Where the store runs: `worker` a worker thread (the default wherever the
 * built entry exists), `direct` the class on the caller's thread, `loopback`
 * the worker protocol on the caller's thread.
 */
export type KnowledgeHostKind = "direct" | "loopback" | "worker";

const HOST_KINDS: readonly string[] = ["direct", "loopback", "worker"];

export function resolveKnowledgeHost(
  requested: string | undefined,
  workerBuilt: boolean
): { kind: KnowledgeHostKind; reason: string } {
  if (requested === undefined || requested === "") {
    // A runtime run from source (tests, tsx) has no worker entry; the class is then the
    // cheaper in-process host — loopback is for exercising the protocol on purpose.
    return workerBuilt
      ? { kind: "worker", reason: "default" }
      : { kind: "direct", reason: "default; worker entry not built in this runtime" };
  }
  if (!HOST_KINDS.includes(requested)) {
    return { kind: "direct", reason: `MOKUN_KNOWLEDGE_HOST=${requested} is not a host` };
  }
  if (requested === "worker" && !workerBuilt) {
    return { kind: "loopback", reason: "worker entry not built in this runtime" };
  }
  return { kind: requested as KnowledgeHostKind, reason: "MOKUN_KNOWLEDGE_HOST" };
}

/** The one way production code gets an index; consumers hold the async `KnowledgeIndex`, not the class. */
export function openKnowledgeIndex(options: ProjectKnowledgeIndexOptions): KnowledgeIndex {
  const { kind, reason } = resolveKnowledgeHost(
    process.env.MOKUN_KNOWLEDGE_HOST,
    knowledgeWorkerAvailable()
  );
  logRuntimeEvent("project-knowledge", "index host", { host: kind, reason });
  if (kind === "direct") return new ProjectKnowledgeIndex(options);
  return new KnowledgeIndexClient(options, (hooks) =>
    kind === "worker" ? new KnowledgeWorkerHost(hooks) : loopbackTransport(hooks)
  );
}
