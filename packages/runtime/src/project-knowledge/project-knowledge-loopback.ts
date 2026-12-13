/**
 * The store on the owner's own thread behind the worker protocol: every
 * message is cloned and delivered on a later turn, so a run without a built
 * worker entry (a source run, the tests) executes the shipped protocol and a
 * payload that would not survive a real worker fails here too.
 */

import { spawnLoopbackWorker } from "../embeddings/worker-rpc-loopback.js";
import { startKnowledgeService } from "./project-knowledge-service.js";
import {
  KnowledgeWorkerHost,
  type KnowledgeHostHooks,
  type KnowledgeWorkerHostOptions
} from "./project-knowledge-worker-host.js";

export function loopbackTransport(
  hooks: KnowledgeHostHooks,
  options: Omit<KnowledgeWorkerHostOptions, "spawn"> = {}
): KnowledgeWorkerHost {
  return new KnowledgeWorkerHost(hooks, {
    ...options,
    spawn: () =>
      spawnLoopbackWorker((port) => startKnowledgeService(structuredClone(hooks.init()), port))
  });
}
