import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";

let world: World;

const internet = () => world.page.getByRole("switch", { name: "Internet access" });
const onlyHere = () => world.page.getByText("Only in this project");

async function openProjectShellPage(): Promise<void> {
  const { page } = world;
  const settingsTab = page.getByRole("radio", { name: "Settings" });
  // Until the shell is connected, its start opens the last chat over the home.
  await expect
    .poll(
      async () => {
        await page.locator("aside,nav").getByText("project", { exact: true }).first().click();
        await page.waitForTimeout(1_000);
        return settingsTab.isVisible();
      },
      { timeout: 30_000 }
    )
    .toBe(true);
  await settingsTab.click();
  await page.getByRole("button", { name: "Shell & security" }).last().click();
  await internet().waitFor();
}

beforeAll(async () => {
  world = await startWorld({
    spaOrigin: inject("spaOrigin"),
    script: () => ({ text: "ok" }),
    guiMode: "code"
  });
  world.page.setDefaultTimeout(15_000);
  await world.action("addAllowedCommands", { prefixes: ["make docs"], scope: "global" });
  await world.action("addAllowedCommands", { prefixes: ["pnpm lint"], scope: "project" });
  await world.page.reload({ waitUntil: "domcontentloaded" });
});
afterAll(async () => world?.stop());

describe("journey 9: a project's own shell settings", () => {
  it("opens from the project's home", openProjectShellPage);

  it("marks a changed value as the project's own and gives it back to the app", async () => {
    expect(await onlyHere().count()).toBe(0);
    await internet().click();
    await onlyHere().waitFor();
    await expect.poll(() => internet().isChecked()).toBe(true);
    await world.page.getByRole("button", { name: "Use the app setting" }).click();
    await onlyHere().waitFor({ state: "detached" });
    await expect.poll(() => internet().isChecked()).toBe(false);
  });

  it("lists the project's grants and only counts the app's", async () => {
    await world.page.getByText("pnpm lint").waitFor();
    expect(await world.page.getByText("make docs").count()).toBe(0);
    await world.page.getByRole("button", { name: /Allowed in all projects.*1/ }).waitFor();
  });
});
