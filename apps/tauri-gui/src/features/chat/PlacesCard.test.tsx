// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { PlacesView } from "../../domain/places.js";
import {
  patchChatAppearancePrefs,
  resetChatAppearancePrefsForTests
} from "./chat-appearance-prefs.js";
import { setUiPlatform } from "../../ui/ui-platform.js";
import { PlacesCard, type PlacesActions } from "./PlacesCard.js";
import { resetMapStyleCacheForTests } from "./place-map-style.js";
import { resetPlaceCoordinatesForTests } from "./use-place-coordinates.js";

// jsdom has no WebGL: a recording stand-in for the parts of MapLibre the card uses.
const mapLibre = vi.hoisted(() => {
  const maps: Array<{
    options: { container: HTMLElement; interactive: boolean };
    flyTo: ReturnType<typeof vi.fn>;
    jumpTo: ReturnType<typeof vi.fn>;
    fitBounds: ReturnType<typeof vi.fn>;
    setStyle: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  }> = [];
  class FakeMap {
    flyTo = vi.fn();
    jumpTo = vi.fn();
    fitBounds = vi.fn();
    setStyle = vi.fn();
    remove = vi.fn();
    constructor(public options: { container: HTMLElement; interactive: boolean }) {
      maps.push(this);
    }
    once(_event: string, callback: () => void): void {
      callback();
    }
  }
  class FakeMarker {
    constructor(private options: { element: HTMLElement }) {}
    setLngLat(_lngLat: [number, number]): this {
      return this;
    }
    addTo(map: FakeMap): this {
      map.options.container.appendChild(this.options.element);
      return this;
    }
    getElement(): HTMLElement {
      return this.options.element;
    }
  }
  class FakeBounds {
    points: Array<[number, number]> = [];
    constructor(...points: Array<[number, number]>) {
      this.points.push(...points);
    }
    extend(point: [number, number]): this {
      this.points.push(point);
      return this;
    }
  }
  return { maps, FakeMap, FakeMarker, FakeBounds, setWorkerUrl: vi.fn() };
});

vi.mock("maplibre-gl", () => ({
  Map: mapLibre.FakeMap,
  Marker: mapLibre.FakeMarker,
  LngLatBounds: mapLibre.FakeBounds,
  setWorkerUrl: mapLibre.setWorkerUrl
}));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

const places: PlacesView = {
  title: "Cafés in Kreuzberg",
  region: "Berlin, Germany",
  places: [
    {
      name: "Café Beispiel",
      address: "Musterstraße 1, 10999 Berlin",
      note: "Quiet back room",
      searchQuery: "Café Beispiel, Musterstraße 1, 10999 Berlin",
      appleMapsUrl: "https://maps.apple.com/?q=Caf%C3%A9%20Beispiel",
      googleMapsUrl: "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20Beispiel"
    },
    {
      name: "Bar Beispiel",
      searchQuery: "Bar Beispiel",
      appleMapsUrl: "https://maps.apple.com/?q=Bar%20Beispiel",
      googleMapsUrl: ""
    }
  ]
};

describe("PlacesCard", () => {
  it("draws the header and a numbered list with note and address", () => {
    render(<PlacesCard mode="light" places={places} actions={{ open: vi.fn() }} />);
    expect(screen.getByText("Cafés in Kreuzberg")).toBeTruthy();
    expect(screen.getByText("Berlin, Germany")).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("1")).toBeTruthy();
    expect(within(rows[0]!).getByText("Quiet back room")).toBeTruthy();
    expect(within(rows[0]!).getByText("Musterstraße 1, 10999 Berlin")).toBeTruthy();
    expect(within(rows[1]!).getByText("2")).toBeTruthy();
  });

  it("falls back to the default title", () => {
    render(<PlacesCard mode="dark" places={{ places: places.places }} />);
    expect(screen.getByText("Places")).toBeTruthy();
  });

  it("opens the runtime URLs of the clicked app", () => {
    const open = vi.fn();
    render(<PlacesCard mode="light" places={places} actions={{ open }} />);
    fireEvent.click(screen.getByRole("button", { name: "Open Café Beispiel in Apple Maps" }));
    fireEvent.click(screen.getByRole("button", { name: "Open Café Beispiel in Google Maps" }));
    expect(open).toHaveBeenNthCalledWith(1, places.places[0]!.appleMapsUrl);
    expect(open).toHaveBeenNthCalledWith(2, places.places[0]!.googleMapsUrl);
  });

  it("leaves Apple Maps to macOS", () => {
    setUiPlatform("windows");
    try {
      render(<PlacesCard mode="light" places={places} actions={{ open: vi.fn() }} />);
      expect(screen.queryByRole("button", { name: "Open Café Beispiel in Apple Maps" })).toBeNull();
      expect(
        screen.getByRole("button", { name: "Open Café Beispiel in Google Maps" })
      ).toBeTruthy();
    } finally {
      setUiPlatform("macos");
    }
  });

  it("offers only the buttons that have an https URL", () => {
    render(<PlacesCard mode="light" places={places} actions={{ open: vi.fn() }} />);
    expect(screen.queryByRole("button", { name: "Open Bar Beispiel in Google Maps" })).toBeNull();
    expect(screen.getByRole("button", { name: "Open Bar Beispiel in Apple Maps" })).toBeTruthy();
  });

  it("disables the buttons without an opener", () => {
    render(<PlacesCard mode="light" places={places} />);
    const button = screen.getByRole("button", {
      name: "Open Café Beispiel in Apple Maps"
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
  });
});

const coordinates = [
  { lat: 52.499, lng: 13.42 },
  { lat: 52.503, lng: 13.411 }
];
const MAP_LABEL = "Map of the listed places";

function stubStyleFetch(): ReturnType<typeof vi.fn> {
  const fetchStyle = vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      version: 8,
      layers: [{ id: "background", type: "background", paint: { "background-color": "#000" } }]
    })
  });
  vi.stubGlobal("fetch", fetchStyle);
  return fetchStyle;
}

function renderCard(
  messageId: string,
  resolve: Mock<NonNullable<PlacesActions["resolve"]>>,
  extra: { openSettings?: () => void; mode?: "light" | "dark" } = {}
): ReturnType<typeof render> {
  const actions = { open: vi.fn(), resolve, ...extra };
  return render(
    <PlacesCard
      mode={extra.mode ?? "light"}
      messageId={messageId}
      places={places}
      actions={actions}
    />
  );
}

describe("PlacesCard map", () => {
  beforeEach(() => {
    mapLibre.maps.length = 0;
    resetPlaceCoordinatesForTests();
    resetMapStyleCacheForTests();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    resetChatAppearancePrefsForTests();
  });

  it("draws the map with numbered pins once the runtime resolved coordinates", async () => {
    stubStyleFetch();
    const resolve = vi.fn().mockResolvedValue({ success: true, coordinates });
    renderCard("m1", resolve);
    expect(screen.queryByRole("img", { name: MAP_LABEL })).toBeNull();
    const map = await screen.findByRole("img", { name: MAP_LABEL });
    await waitFor(() => expect(mapLibre.maps).toHaveLength(1));
    expect(resolve).toHaveBeenCalledWith("m1");
    expect(mapLibre.maps[0]!.options.interactive).toBe(false);
    expect(mapLibre.maps[0]!.fitBounds).toHaveBeenCalledTimes(1);
    expect(within(map).getByRole("button", { name: "Café Beispiel" }).textContent).toBe("1");
    expect(within(map).getByRole("button", { name: "Bar Beispiel" }).textContent).toBe("2");
    expect(screen.getByText("Places looked up via OpenStreetMap")).toBeTruthy();
  });

  it("zooms to a single pin instead of fitting bounds", async () => {
    stubStyleFetch();
    const resolve = vi
      .fn()
      .mockResolvedValue({ success: true, coordinates: [coordinates[0], null] });
    renderCard("m2", resolve);
    await waitFor(() => expect(mapLibre.maps).toHaveLength(1));
    expect(mapLibre.maps[0]!.jumpTo).toHaveBeenCalledWith({ center: [13.42, 52.499], zoom: 15 });
    expect(screen.queryByRole("button", { name: "Bar Beispiel" })).toBeNull();
  });

  it("selects a pin from its row and flies there", async () => {
    stubStyleFetch();
    const resolve = vi.fn().mockResolvedValue({ success: true, coordinates });
    renderCard("m3", resolve);
    await screen.findByRole("img", { name: MAP_LABEL });
    const rows = screen.getAllByRole("listitem");
    await act(async () => {
      fireEvent.click(within(rows[1]!).getByText("Bar Beispiel"));
    });
    expect(rows[1]!.getAttribute("aria-current")).toBe("true");
    expect(mapLibre.maps[0]!.flyTo).toHaveBeenLastCalledWith({
      center: [13.411, 52.503],
      essential: false
    });
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole("img", { name: MAP_LABEL })).getByRole("button", {
          name: "Café Beispiel"
        })
      );
    });
    expect(rows[0]!.getAttribute("aria-current")).toBe("true");
  });

  it("keeps the plain list when nothing resolved", async () => {
    stubStyleFetch();
    const resolve = vi.fn().mockResolvedValue({ success: false, reason: "not_found" });
    renderCard("m4", resolve);
    await waitFor(() => expect(resolve).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("img", { name: MAP_LABEL })).toBeNull();
    expect(mapLibre.maps).toHaveLength(0);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("shows no map and no notice when the runtime refuses the lookup", async () => {
    const resolve = vi.fn().mockResolvedValue({ success: false, reason: "disabled" });
    renderCard("m5", resolve);
    await waitFor(() => expect(resolve).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByRole("img", { name: MAP_LABEL })).toBeNull();
    expect(screen.queryByText("Places looked up via OpenStreetMap")).toBeNull();
  });

  it("does not ask the runtime or fetch tiles while the setting is off", async () => {
    patchChatAppearancePrefs({ mapLookupOnline: false });
    const fetchStyle = stubStyleFetch();
    const resolve = vi.fn().mockResolvedValue({ success: true, coordinates });
    renderCard("m6", resolve);
    await act(async () => {});
    expect(resolve).not.toHaveBeenCalled();
    expect(fetchStyle).not.toHaveBeenCalled();
    expect(mapLibre.maps).toHaveLength(0);
  });

  it("drops the map when the style cannot be fetched", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    renderCard("m7", vi.fn().mockResolvedValue({ success: true, coordinates }));
    await waitFor(() => expect(screen.queryByRole("img", { name: MAP_LABEL })).toBeNull());
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });

  it("links the notice to the setting", async () => {
    stubStyleFetch();
    const openSettings = vi.fn();
    renderCard("m8", vi.fn().mockResolvedValue({ success: true, coordinates }), {
      openSettings,
      mode: "dark"
    });
    fireEvent.click(await screen.findByRole("button", { name: "Settings" }));
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it("restyles the map in place when the theme changes", async () => {
    stubStyleFetch();
    const resolve = vi.fn().mockResolvedValue({ success: true, coordinates });
    const actions = { open: vi.fn(), resolve };
    const view = render(
      <PlacesCard mode="light" messageId="m9" places={places} actions={actions} />
    );
    await screen.findByRole("img", { name: MAP_LABEL });
    await waitFor(() => expect(mapLibre.maps).toHaveLength(1));
    view.rerender(<PlacesCard mode="dark" messageId="m9" places={places} actions={actions} />);
    await waitFor(() => expect(mapLibre.maps[0]!.setStyle).toHaveBeenCalledTimes(1));
    expect(mapLibre.maps).toHaveLength(1);
  });

  it("applies a theme change that arrives while the map is still loading", async () => {
    let release = (): void => {};
    const gate = new Promise<void>((done) => {
      release = done;
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await gate;
        return {
          ok: true,
          json: async () => ({
            version: 8,
            layers: [
              { id: "background", type: "background", paint: { "background-color": "#000" } }
            ]
          })
        };
      })
    );
    const resolve = vi.fn().mockResolvedValue({ success: true, coordinates });
    const actions = { open: vi.fn(), resolve };
    const view = render(
      <PlacesCard mode="light" messageId="m10" places={places} actions={actions} />
    );
    await screen.findByRole("img", { name: MAP_LABEL });
    expect(mapLibre.maps).toHaveLength(0);
    view.rerender(<PlacesCard mode="dark" messageId="m10" places={places} actions={actions} />);
    release();
    await waitFor(() => expect(mapLibre.maps).toHaveLength(1));
    await waitFor(() => expect(mapLibre.maps[0]!.setStyle).toHaveBeenCalledTimes(1));
    expect(mapLibre.maps).toHaveLength(1);
  });
});
