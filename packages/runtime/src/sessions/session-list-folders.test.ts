import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { listStoredSessionFolders } from "./session-list-store.js";
import { saveSession } from "./session-store.js";
import { defaultSettings } from "../agent/theme.js";

const previousHome = process.env.HOME;

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-session-folders-");
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

describe("listStoredSessionFolders", () => {
  it("lists the working folder of every stored chat once, chats without one add nothing", () => {
    const message = [{ role: "user", text: "hello", createdAt: 1 }];
    saveSession("chat-a", { messages: message, workingFolder: "/data/ledger" }, defaultSettings);
    saveSession("chat-b", { messages: message, workingFolder: "/data/ledger" }, defaultSettings);
    saveSession("chat-c", { messages: message, workingFolder: "/data/archive" }, defaultSettings);
    saveSession("chat-d", { messages: message }, defaultSettings);

    expect(listStoredSessionFolders().sort()).toEqual(["/data/archive", "/data/ledger"]);
  });
});
