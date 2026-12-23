import { mkdirSync, symlinkSync } from "node:fs";
import net from "node:net";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { isOwnFolder } from "./own-folder.js";
import { connectHost, listenAsOnlyHost } from "./shared-host.js";

describe("the folder shared hosts listen in", () => {
  it("is ours only when it is a folder this user made", () => {
    const dir = makeTempDirSync("mokun-sh-");
    const link = path.join(dir, "link");
    symlinkSync(dir, link);
    expect(isOwnFolder(dir)).toBe(true);
    expect(isOwnFolder(link)).toBe(false);
    expect(isOwnFolder(path.join(dir, "absent"))).toBe(false);
    expect(isOwnFolder(dir, (process.getuid?.() ?? 0) + 1)).toBe(false);
  });

  it.skipIf(process.platform === "win32")("is not used when someone else prepared it", async () => {
    const root = makeTempDirSync("mokun-sh-");
    const theirs = path.join(root, "theirs");
    const dir = path.join(root, "ours");
    mkdirSync(theirs);
    symlinkSync(theirs, dir);
    const waiting = net.createServer();
    await new Promise<void>((resolve) => waiting.listen(path.join(theirs, "h.sock"), resolve));
    const address = path.join(dir, "h.sock");
    expect(await connectHost(address)).toBeNull();
    await expect(listenAsOnlyHost(net.createServer(), { address, dir })).rejects.toThrow(
      "not ours"
    );
    await new Promise((resolve) => waiting.close(resolve));
  });
});
