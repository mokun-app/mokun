import { describe, expect, it } from "vitest";
import { listenMenuCommands, readMenuCommand } from "./desktop-menu.js";

describe("desktop-menu", () => {
  it("maps known menu ids and rejects unknown ones", () => {
    expect(readMenuCommand("new-chat")).toBe("new-chat");
    expect(readMenuCommand("open-folder")).toBe("open-folder");
    expect(readMenuCommand("settings")).toBe("settings");
    expect(readMenuCommand("export-markdown")).toBe("export-markdown");
    expect(readMenuCommand("export-html")).toBe("export-html");
    expect(readMenuCommand("export-json")).toBe("export-json");
    expect(readMenuCommand("export-pdf")).toBe("export-pdf");
    expect(readMenuCommand("export-markdown")).toBe("export-markdown");
    expect(readMenuCommand("quit")).toBeNull();
  });

  it("no-ops outside the Tauri runtime", async () => {
    const unlisten = await listenMenuCommands(() => {});
    expect(typeof unlisten).toBe("function");
    unlisten();
  });
});
