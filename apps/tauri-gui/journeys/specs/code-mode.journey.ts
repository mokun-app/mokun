import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";
import { composer } from "../fixtures/ui.js";

let world: World;

beforeAll(async () => {
  world = await startWorld({
    spaOrigin: inject("spaOrigin"),
    script: () => ({ text: "ok" }),
    rememberedCodeFolder: true
  });
});
afterAll(async () => world?.stop());

describe("journey 3: switch to Code mode", () => {
  it("opens the code surface on the remembered code folder, not the chat workspace", async () => {
    const { page } = world;
    const project = page.locator("aside,nav").getByText("my-code-project", { exact: true });
    await composer(page).waitFor({ timeout: 30_000 });
    expect(await project.count()).toBe(0);
    await page.getByRole("radio", { name: /Code/ }).click();

    await project.waitFor({ timeout: 15_000 });
    await expect(
      page.getByRole("radio", { name: /Code/ }).getAttribute("aria-checked")
    ).resolves.toBe("true");
    expect(await page.locator("body").innerText()).not.toContain("Mokun Chat");
  });

  // The folder picker is a native dialog (Rust `pick_workspace_folder`); a
  // browser has none, so the "no remembered folder" branch can only be driven
  // through the packaged app (`apps/tauri-gui/e2e`, tauri-driver on Linux/Windows).
  it.todo("offers the folder picker when Code has no remembered folder (native dialog)");
});
