import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { startWorld, type World } from "../fixtures/world.js";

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
    await page.getByText("No repo required.").waitFor({ timeout: 30_000 });
    await page.getByRole("radio", { name: /Code/ }).click();

    await page.getByText("Ready when the repo is.").waitFor({ timeout: 15_000 });
    await expect(
      page.getByRole("radio", { name: /Code/ }).getAttribute("aria-checked")
    ).resolves.toBe("true");
    const switcher = await page.locator("body").innerText();
    expect(switcher).toContain("my-code-project");
    expect(switcher).not.toContain("Mokun Chat");
    await expect(page.getByText("No repo required.").count()).resolves.toBe(0);
  });

  // The folder picker is a native dialog (Rust `pick_workspace_folder`); a
  // browser has none, so the "no remembered folder" branch can only be driven
  // through the packaged app (`apps/tauri-gui/e2e`, tauri-driver on Linux/Windows).
  it.todo("offers the folder picker when Code has no remembered folder (native dialog)");
});
