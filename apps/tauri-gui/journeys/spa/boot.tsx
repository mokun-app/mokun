/**
 * Journey entry: the product's `AppRoot` on the real HTTP+WS transport
 * (`?port=&token=` of a running `mokun gui run`), with none of the parity
 * harness' scripted fixtures. The window's folder and tab come from the
 * localStorage keys the product itself writes, which the journey seeds.
 * `?platform=windows|linux` renders that platform's chrome, menu and shortcuts;
 * without it the app falls back to its macOS presentation.
 */

import { createRoot } from "react-dom/client";
import { AppRoot } from "../../src/app/App.js";
import { createHttpWsTransport } from "../../src/infrastructure/runtime/http-ws-transport.js";
import "../../src/ui/theme/globals.css";
import "../../src/ui/theme/light.css";
import "../../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const platformParam = params.get("platform");
const platform = platformParam === "windows" || platformParam === "linux" ? platformParam : null;
const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("missing #root element");

createRoot(rootEl).render(
  <AppRoot
    transport={createHttpWsTransport({
      port: Number(params.get("port") ?? "0"),
      token: params.get("token") ?? ""
    })}
    onboardingMode="off"
    {...(platform ? { platformOverride: platform } : {})}
  />
);
