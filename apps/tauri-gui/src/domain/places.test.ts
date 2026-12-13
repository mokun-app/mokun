import { describe, expect, it } from "vitest";
import { readPlaceCoordinates, readPlaces } from "./places.js";

const place = {
  name: "Café Beispiel",
  address: "Musterstraße 1, 10999 Berlin",
  note: "Quiet back room",
  searchQuery: "Café Beispiel, Musterstraße 1, 10999 Berlin",
  appleMapsUrl: "https://maps.apple.com/?q=Caf%C3%A9%20Beispiel",
  googleMapsUrl: "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20Beispiel"
};

describe("readPlaces", () => {
  it("decodes the runtime shape", () => {
    expect(readPlaces({ title: " Cafés ", region: "Berlin, Germany", places: [place] })).toEqual({
      title: "Cafés",
      region: "Berlin, Germany",
      places: [place]
    });
  });

  it("drops nameless entries and blank optional fields", () => {
    const view = readPlaces({
      places: [{ name: "  " }, { name: "Bar Beispiel", note: " ", address: "" }, 7, null]
    });
    expect(view).toEqual({
      places: [
        { name: "Bar Beispiel", searchQuery: "Bar Beispiel", appleMapsUrl: "", googleMapsUrl: "" }
      ]
    });
  });

  it("rejects a card without a place", () => {
    expect(readPlaces({ places: [] })).toBeUndefined();
    expect(readPlaces({ title: "x" })).toBeUndefined();
    expect(readPlaces("places")).toBeUndefined();
  });
});

describe("readPlaceCoordinates", () => {
  it("aligns valid pins to the places by index", () => {
    expect(
      readPlaceCoordinates(
        [{ lat: 52.499, lng: 13.42 }, null, { lat: 52.5, lng: 13.41, extra: 1 }],
        3
      )
    ).toEqual([{ lat: 52.499, lng: 13.42 }, null, { lat: 52.5, lng: 13.41 }]);
  });

  it("pads a short list and drops invalid entries", () => {
    expect(
      readPlaceCoordinates(
        [
          { lat: 52.499, lng: 13.42 },
          { lat: "x", lng: 1 },
          { lat: 95, lng: 0 }
        ],
        4
      )
    ).toEqual([{ lat: 52.499, lng: 13.42 }, null, null, null]);
  });

  it("is undefined when nothing resolved", () => {
    expect(readPlaceCoordinates([null, null], 2)).toBeUndefined();
    expect(readPlaceCoordinates(undefined, 2)).toBeUndefined();
    expect(readPlaceCoordinates({ lat: 1, lng: 1 }, 1)).toBeUndefined();
  });
});
