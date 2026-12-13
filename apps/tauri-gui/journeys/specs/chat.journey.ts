import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";
import { send, sessionRows } from "../fixtures/ui.js";

const ANSWER = "The scripted answer streams back to the user.";
let world: World;

beforeAll(async () => {
  world = await startWorld({ spaOrigin: inject("spaOrigin"), script: () => ({ text: ANSWER }) });
});
afterAll(async () => world?.stop());

describe("journey 1: send a message", () => {
  it("shows the streamed answer", async () => {
    await send(world.page, "Say hello to the journey test");
    await world.page.getByText(ANSWER).first().waitFor({ timeout: 30_000 });
    expect(world.stub.requests.some((r) => r.lastUser.includes("Say hello"))).toBe(true);
  });

  it("lists the session in the sidebar without further clicks", async () => {
    await sessionRows(world.page).first().waitFor({ timeout: 5_000 });
  });
});
