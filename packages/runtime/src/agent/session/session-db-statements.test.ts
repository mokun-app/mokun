import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { ensureSessionDb, getSessionRow, openSessionDbFile } from "./session-db.js";

const previousHome = process.env.HOME;
let scratch = "";

beforeEach(async () => {
  process.env.HOME = await makeTempDir("mokun-session-stmt-home-");
  scratch = await makeTempDir("mokun-session-stmt-transient-");
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
});

describe("prepared statements follow their own database handle", () => {
  it("keeps the shared handle usable after a transient handle ran the same query and closed", () => {
    const shared = ensureSessionDb();
    expect(getSessionRow(shared, "missing")).toBeUndefined();

    const transient = openSessionDbFile(path.join(scratch, "sessions.db"));
    expect(getSessionRow(transient, "missing")).toBeUndefined();
    transient.close();

    expect(getSessionRow(shared, "missing")).toBeUndefined();
  });
});
