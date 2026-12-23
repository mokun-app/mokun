/**
 * Parity capture boot — DEV ONLY, gated behind `?parity=1`.
 *
 * Boots the real `AppRoot` against the scripted `FakeTransport` with rich
 * fixtures so Playwright can walk every surface unattended and screenshot it
 * at the Swift baseline window size. This module is dynamically imported by
 * `main.tsx` only when the query flag is present — production (Tauri) traffic
 * always flows through the native transport and never loads this file.
 */

import { createRoot } from "react-dom/client";
import { AppRoot } from "../app/App.js";
import { FakeTransport } from "./fake-runtime.js";
import type { TransportAdapter } from "../infrastructure/runtime/runtime-client.js";
import { createHttpWsTransport } from "../infrastructure/runtime/http-ws-transport.js";
import {
  emptySessionSnapshot,
  populatedSessionSnapshot,
  projectsSessionSnapshot,
  chatTranscriptSessionSnapshot,
  chatOverviewSessionSnapshot
} from "./fixtures/agent-state.js";
import { registerMcpSkillResponders } from "./parity-mcp-skills-responders.js";
import { registerMemoryResponders } from "./parity-memory-responders.js";
import {
  registerDesignResponders,
  registerProjectResponders
} from "./parity-project-responders.js";
import { registerSessionResponders, type ParityScripted } from "./parity-session-responders.js";
import { registerSiteResponders } from "./parity-site-responders.js";
import { siteLang, siteScene, siteSnapshot } from "./fixtures/site-showcase.js";
import {
  type LocalModelsSnapshot,
  registerLocalModelResponders
} from "./parity-local-models-responders.js";
import { registerSettingsResponders } from "./parity-settings-responders.js";
import { typeScale } from "../ui/theme/tokens.js";
import "../ui/theme/globals.css";
import "../ui/theme/light.css";
import "../ui/theme/dark.css";

/** Scripted responders in registration order; the design fixture overrides `listProjects`. */
function registerParityResponders(scripted: ParityScripted, params: URLSearchParams): void {
  registerSessionResponders(scripted, params);
  registerSettingsResponders(scripted);
  registerMcpSkillResponders(scripted);
  registerMemoryResponders(scripted);
  registerProjectResponders(scripted);
  if (params.get("fixture") === "design") registerDesignResponders(scripted);
  if (params.get("fixture") === "site") registerSiteResponders(scripted, params);
}

/** Emits the fixture session snapshot once the scripted transport connects. */
function emitSnapshotOnConnect(
  transport: TransportAdapter,
  fakeTransport: FakeTransport | null,
  params: URLSearchParams,
  localModels: LocalModelsSnapshot | null
): void {
  const originalConnect = transport.connect.bind(transport);
  transport.connect = async (root, surface, onEvent, onLoss) => {
    const info = await originalConnect(root, surface, onEvent, onLoss);
    setTimeout(() => {
      if (fakeTransport?.connected) {
        const fixture =
          params.get("fixture") === "site"
            ? siteSnapshot(siteScene(params), siteLang(params))
            : params.get("fixture") === "projects"
              ? projectsSessionSnapshot("s-populated")
              : params.get("fixture") === "chat-transcript"
                ? chatTranscriptSessionSnapshot("s-populated")
                : params.get("fixture") === "overview"
                  ? chatOverviewSessionSnapshot("s-populated")
                  : params.get("state") === "empty"
                    ? /* Swift empty baselines show a fresh chat: no catalog row selected. */
                      emptySessionSnapshot()
                    : populatedSessionSnapshot("s-populated");
        fakeTransport.emit("state", {
          ...fixture,
          ...localModels,
          ...(params.has("incognito") ? { incognito: true } : {}),
          workspaceRoot: root
        } as unknown);
      }
    }, 80);
    return info;
  };
}

/** Deterministic workspace + theme for capture runs (override via URL). */
function applyCapturePreferences(params: URLSearchParams): void {
  // Swift reference profile renders chat prose + composer at the chat base size (`chatFontSize`).
  const fontSize = params.get("fontSize");
  if (fontSize && Number.isFinite(Number(fontSize))) {
    window.localStorage.setItem("mokun.chatFontSize", String(Number(fontSize)));
  }
  const theme = params.get("theme");
  if (theme === "dark" || theme === "light") {
    window.localStorage.setItem("mokun.theme", JSON.stringify(theme));
  }
  const surface = params.get("surface");
  if (surface === "chat" || surface === "code" || surface === "design") {
    window.localStorage.setItem("mokun.surface", JSON.stringify(surface));
  }
  // Inspector visibility is persisted by the titlebar toggle; captures pin it
  // (`inspector=hidden` = Swift 02) so one state never leaks into the next.
  const inspector = params.get("inspector");
  if (inspector === "hidden" || inspector === "shown") {
    window.localStorage.setItem("mokun.inspectorMode", JSON.stringify(inspector));
  } else {
    window.localStorage.removeItem("mokun.inspectorMode");
  }
  // Swift 33/48/49 transcript references: default to the chat base size
  // when no explicit `fontSize` param is given.
  if (!fontSize && params.get("fixture") === "chat-transcript") {
    window.localStorage.setItem("mokun.chatFontSize", String(typeScale.chatBase));
  }
  const welcome = params.has("welcome");
  if (!welcome) {
    const preset = params.get("workspace") ?? "/Users/dev/Developer/raytracing";
    const presetName = preset.endsWith("/mokun/Chat Workspace")
      ? "Mokun Chat"
      : preset.split("/").pop();
    window.localStorage.setItem(
      "mokun.workspace",
      JSON.stringify({ root: preset, name: presetName })
    );
  } else {
    window.localStorage.removeItem("mokun.workspace");
  }
}

/** Welcome-screen fixtures: recent spaces and chat/design project records. */
function welcomeFixtures(params: URLSearchParams, welcome: boolean) {
  const welcomeRecentSpaces =
    welcome || params.has("recents")
      ? [
          ["raytracing", "raytracing", "/Users/dev/Developer/raytracing", 4],
          ["mokun", "mokun", "/Users/dev/Developer/mokun", 18],
          ["fluid", "fluid-simulator", "/Users/dev/Developer/fluid-simulator", 30],
          ["notes", "research-notes", "/Users/dev/Documents/research-notes", 52],
          ["metal", "metal-playground", "/Users/dev/Developer/metal-playground", 79],
          ["site", "portfolio", "/Users/dev/Sites/portfolio", 110]
        ].map(([id, name, path, minutes]) => ({
          id: String(id),
          name: String(name),
          path: String(path),
          lastOpened: Date.now() - Number(minutes) * 60_000
        }))
      : [];
  // Chat and design project records (ms stamps), merged into the Recent list
  // so captures show all three kinds.
  const welcomeProjects = welcome
    ? [
        {
          id: "trip-planning",
          name: "Trip planning",
          updatedAt: Date.now() - 400 * 60_000,
          lastViewedAt: Date.now() - 11 * 60_000,
          isDesign: false
        },
        {
          id: "launch-site",
          name: "Launch site",
          updatedAt: Date.now() - 25 * 60_000,
          isDesign: true
        }
      ]
    : [];
  return { welcomeRecentSpaces, welcomeProjects };
}

export function bootParitySession(rootEl: HTMLElement): void {
  const params = new URLSearchParams(window.location.search);
  // `real=1` boots the REAL transport against a live `mokun gui run` backend
  // (port/token via URL — E2E only, never the packaged app).
  const transport =
    params.get("real") === "1"
      ? createHttpWsTransport({
          port: Number(params.get("port") ?? "0"),
          token: params.get("token") ?? ""
        })
      : new FakeTransport();
  const fakeTransport = transport instanceof FakeTransport ? transport : null;

  if ("respondOk" in transport)
    registerParityResponders(transport as unknown as ParityScripted, params);
  const localModels = fakeTransport ? registerLocalModelResponders(fakeTransport, params) : null;
  emitSnapshotOnConnect(transport, fakeTransport, params, localModels);
  applyCapturePreferences(params);
  const welcome = params.has("welcome");
  const { welcomeRecentSpaces, welcomeProjects } = welcomeFixtures(params, welcome);

  // The capture harness mounts once. React StrictMode intentionally remounts
  // effects in development, which races the scripted transport snapshot and
  // produces fixture drift that the packaged app never sees.
  createRoot(rootEl).render(
    <AppRoot
      transport={transport}
      welcomeRecentSpaces={welcomeRecentSpaces}
      welcomeProjects={welcomeProjects}
      {...(welcome ? { welcomeGreeting: "End the week with a flourish." } : {})}
      onboardingMode={params.has("onboarding") ? "force" : "off"}
      {...(params.get("platform") === "windows" || params.get("platform") === "linux"
        ? { platformOverride: params.get("platform") as "windows" | "linux" }
        : {})}
    />
  );
}
