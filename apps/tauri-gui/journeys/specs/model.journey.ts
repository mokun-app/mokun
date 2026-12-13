import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";
import { modelPill, send } from "../fixtures/ui.js";

const FIRST = "stub-model";
const SECOND = "qwen3.6-35b-a3b";
let world: World;

beforeAll(async () => {
  world = await startWorld({
    spaOrigin: inject("spaOrigin"),
    script: () => ({ text: "ok" }),
    models: [FIRST, SECOND]
  });
});
afterAll(async () => world?.stop());

async function thinkingLevels(): Promise<string[]> {
  const group = world.page
    .locator("[role='radiogroup'], [role='tablist']")
    .filter({ hasText: "Off" });
  return (await group.last().innerText())
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

describe("journey 4: switch model in the composer", () => {
  it("shows that model's thinking levels and runs the next message on it", async () => {
    const { page } = world;
    await modelPill(page, FIRST).waitFor({ timeout: 30_000 });
    await modelPill(page, FIRST).click();
    await page.getByText("THINKING", { exact: false }).waitFor();
    expect(await thinkingLevels()).toEqual(["Off", "Auto", "High"]);

    // The runtime knows this model only switches thinking on and off.
    await page.getByText(SECOND, { exact: true }).click();
    await modelPill(page, SECOND).waitFor({ timeout: 10_000 });
    await modelPill(page, SECOND).click();
    await page.getByText("THINKING", { exact: false }).waitFor();
    expect(await thinkingLevels()).toEqual(["Off", "On"]);
    await page.keyboard.press("Escape");

    await send(page, "which model are you");
    await page.getByText("ok", { exact: true }).first().waitFor({ timeout: 30_000 });
    expect(
      world.stub.requests.some((r) => r.model === SECOND && r.lastUser.includes("which model"))
    ).toBe(true);
  });
});
