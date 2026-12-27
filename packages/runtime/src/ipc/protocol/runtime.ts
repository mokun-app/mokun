export interface IpcRuntimeMethods {
  /**
   * The process that started this runtime is done with it. It closes its own sockets
   * first. `kept: true`: other clients are connected, the runtime now ends itself once
   * nothing needs it, and the caller drops its handle without signalling it.
   * `kept: false`: nobody else needs it and the caller ends it. Local clients only; a
   * client that merely attached just closes its sockets.
   */
  releaseRuntime: { params: undefined; result: { kept: boolean } };
}
