import { writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import { buildLaunchpad } from "../definitions/handlers/browser-pane-launchpad.js";
import { BrowserPaneVisits } from "./browser-pane-visits.js";

vi.mock("./browser-pane-dev-origins.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./browser-pane-dev-origins.js")>()),
  devServersOfSession: () => [
    {
      origin: "http://loopback:5173",
      url: "http://localhost:5173",
      port: 5173,
      taskId: "t1",
      command: "vite",
      startedAt: 1
    },
    {
      origin: "http://loopback:4000",
      url: "http://localhost:4000",
      port: 4000,
      taskId: "t2",
      command: "serve",
      startedAt: 2
    }
  ]
}));

describe("launchpad server icons", () => {
  it("joins the icon of a page of the same origin, loopback spellings alike", () => {
    const shellRoot = makeTempDirSync("launchpad-fav-");
    writeFileSync(path.join(shellRoot, "package.json"), JSON.stringify({ scripts: {} }));
    const icon = `data:image/png;base64,${Buffer.from(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7])).toString("base64")}`;
    const visits = new BrowserPaneVisits();
    visits.note("http://127.0.0.1:5173/app", "App");
    visits.setFavicon("http://127.0.0.1:5173/app", icon);
    const { servers, recent } = buildLaunchpad({ shellRoot, sessionId: "s" }, visits);
    expect(servers.find((server) => server.port === 5173)?.favicon).toBe(icon);
    expect(servers.find((server) => server.port === 4000)).not.toHaveProperty("favicon");
    expect(recent[0]?.favicon).toBe(icon);
  });
});
