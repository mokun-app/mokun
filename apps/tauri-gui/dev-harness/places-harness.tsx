/**
 * Dev-only page for looking at the place card with its live map: vite dev
 * serves `/dev-harness/places.html`; the production build only takes
 * `index.html`, so this never ships. Query: `theme=light|dark`,
 * `lookup=off|fail|empty` (default: resolves), `delay=<ms>` for the skeleton,
 * `places=1|2|3`. Invented data; the actions are stubs.
 */

import { createRoot } from "react-dom/client";
import { PlacesCard, type PlacesActions } from "../src/features/chat/PlacesCard.js";
import { patchChatAppearancePrefs } from "../src/features/chat/chat-appearance-prefs.js";
import type { PlacesView } from "../src/domain/places.js";
import { paletteFor, type ThemeMode } from "../src/ui/theme/tokens.js";
import "../src/ui/theme/globals.css";
import "../src/ui/theme/light.css";
import "../src/ui/theme/dark.css";

const params = new URLSearchParams(window.location.search);
const mode: ThemeMode = params.get("theme") === "dark" ? "dark" : "light";
const lookup = params.get("lookup");
const delay = Number(params.get("delay") ?? 0);
const count = Math.min(3, Math.max(1, Number(params.get("places") ?? 3)));

document.documentElement.dataset.theme = mode;
document.body.style.cssText = `margin:0;padding:24px;background:${paletteFor(mode).windowBackground};font-family:system-ui,sans-serif`;
patchChatAppearancePrefs({ mapLookupOnline: lookup !== "off" });

const places: PlacesView = {
  title: "Cafés in Kreuzberg",
  region: "Berlin, Germany",
  places: [
    {
      name: "Café Beispiel",
      address: "Musterstraße 1, 10999 Berlin",
      note: "Quiet back room, good for reading",
      searchQuery: "Café Beispiel, Musterstraße 1, 10999 Berlin",
      appleMapsUrl: "https://maps.apple.com/?q=Caf%C3%A9%20Beispiel",
      googleMapsUrl: "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20Beispiel"
    },
    {
      name: "Bar Beispiel",
      address: "Beispielweg 12, 10997 Berlin",
      note: "Open late",
      searchQuery: "Bar Beispiel, Beispielweg 12, 10997 Berlin",
      appleMapsUrl: "https://maps.apple.com/?q=Bar%20Beispiel",
      googleMapsUrl: "https://www.google.com/maps/search/?api=1&query=Bar%20Beispiel"
    },
    {
      name: "Rösterei Muster",
      address: "Probeplatz 3, 10961 Berlin",
      searchQuery: "Rösterei Muster, Probeplatz 3, 10961 Berlin",
      appleMapsUrl: "https://maps.apple.com/?q=R%C3%B6sterei%20Muster",
      googleMapsUrl: ""
    }
  ].slice(0, count)
};

const coordinates = [
  { lat: 52.499, lng: 13.42 },
  { lat: 52.5035, lng: 13.4105 },
  { lat: 52.4968, lng: 13.429 }
].slice(0, count);

const actions: PlacesActions = {
  open: (url) => console.info("[harness] open", url),
  openSettings: () => console.info("[harness] open settings"),
  resolve: async () => {
    await new Promise((done) => setTimeout(done, delay));
    if (lookup === "fail") return { success: false, reason: "unavailable" };
    if (lookup === "empty") return { success: false, reason: "not_found" };
    return { success: true, coordinates };
  }
};

createRoot(document.getElementById("root")!).render(
  <div style={{ maxWidth: 640 }}>
    <PlacesCard mode={mode} messageId="harness" places={places} actions={actions} />
  </div>
);
