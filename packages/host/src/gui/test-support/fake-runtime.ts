/**
 * A runtime process reduced to what a second start and `ensure` see: the folder claim, a
 * `/health` answer and a lease. Args: <hash> <mode> <starterPid> [protocolVersion].
 */
import { createServer } from "node:http";

import { writeLockfile } from "@mokun/runtime";

import { claimRuntimeSlot } from "../runtime-claim.js";

const [hash = "", mode = "code", starter = "0", protocol = "1"] = process.argv.slice(2);

const claim = await claimRuntimeSlot({
  workspaceHash: hash,
  mode,
  starterPid: Number(starter),
  handoverWaitMs: 1_000
});
if (!claim.won) {
  process.stdout.write(`${JSON.stringify({ refused: claim.code })}\n`);
  process.exit(75);
}
const server = createServer((_req, res) => {
  const health = { ok: true, protocolVersion: Number(protocol), modelCredential: "missing" };
  res.end(JSON.stringify(health));
});
server.listen(0, "127.0.0.1", () => {
  const { port } = server.address() as { port: number };
  writeLockfile(hash, port, mode, {
    authToken: "token-for-test",
    buildHash: "build-for-test",
    instanceId: `instance-${process.pid}`,
    lifetime: "clients",
    features: ["views", "release"]
  });
  claim.release();
  process.stdout.write(`${JSON.stringify({ ready: process.pid })}\n`);
});
