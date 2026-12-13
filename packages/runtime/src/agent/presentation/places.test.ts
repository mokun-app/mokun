import { describe, expect, it } from "vitest";
import {
  PLACES_MAX,
  buildAppleMapsUrl,
  buildGeocodeQueries,
  buildGoogleMapsUrl,
  buildSearchQuery,
  normalizePlacesFields,
  placesFromArgs,
  placesToolPresentationFields
} from "./places.js";

describe("normalizePlacesFields", () => {
  it("reads an array, a JSON-stringified array and bare names", () => {
    const place = { name: "Café Beispiel", address: "Musterstraße 1, 10999 Berlin", note: "Ruhig" };
    expect(normalizePlacesFields({ places: [place] }).places).toEqual([place]);
    expect(normalizePlacesFields({ places: JSON.stringify([place]) }).places).toEqual([place]);
    expect(normalizePlacesFields({ places: ["Café Beispiel", " Bar Muster "] }).places).toEqual([
      { name: "Café Beispiel" },
      { name: "Bar Muster" }
    ]);
    expect(normalizePlacesFields({ places: "Café Beispiel\nBar Muster" }).places).toHaveLength(2);
    expect(normalizePlacesFields({ places: place }).places).toEqual([place]);
  });

  it("drops places without a name and collapses repeats", () => {
    const { places } = normalizePlacesFields({
      places: [
        { address: "Musterstraße 1" },
        { name: "  " },
        { name: "Café Beispiel", address: "Musterstraße 1" },
        { name: "café beispiel", address: "musterstraße 1" },
        7,
        null
      ]
    });
    expect(places).toEqual([{ name: "Café Beispiel", address: "Musterstraße 1" }]);
  });

  it("caps the number of places and the length of every field", () => {
    const many = Array.from({ length: 14 }, (_, index) => ({ name: `Ort ${index}` }));
    expect(normalizePlacesFields({ places: many }).places).toHaveLength(PLACES_MAX);
    const fields = normalizePlacesFields({
      title: "T".repeat(300),
      region: "R".repeat(300),
      places: [{ name: "N".repeat(300), address: "A".repeat(500), note: "x".repeat(900) }]
    });
    expect(fields.title).toHaveLength(80);
    expect(fields.region).toHaveLength(120);
    expect(fields.places[0]).toEqual({
      name: "N".repeat(120),
      address: "A".repeat(200),
      note: "x".repeat(240)
    });
  });

  it("flattens whitespace in single-line fields", () => {
    const fields = normalizePlacesFields({
      title: " Cafés\nin Kreuzberg ",
      places: [{ name: "Café\tBeispiel" }]
    });
    expect(fields.title).toBe("Cafés in Kreuzberg");
    expect(fields.places[0]?.name).toBe("Café Beispiel");
  });
});

describe("search query", () => {
  it("joins name, address and region", () => {
    expect(
      buildSearchQuery({ name: "Café Beispiel", address: "Musterstraße 1" }, "Berlin, Germany")
    ).toBe("Café Beispiel, Musterstraße 1, Berlin, Germany");
  });

  it("leaves out the region parts the address already names", () => {
    expect(
      buildSearchQuery(
        { name: "Café Beispiel", address: "Musterstraße 1, 10999 Berlin" },
        "Berlin, Germany"
      )
    ).toBe("Café Beispiel, Musterstraße 1, 10999 Berlin, Germany");
    expect(
      buildSearchQuery(
        { name: "Café Beispiel", address: "Musterstraße 1, 10999 Berlin, Germany" },
        "berlin, germany"
      )
    ).toBe("Café Beispiel, Musterstraße 1, 10999 Berlin, Germany");
  });

  it("is the name alone, or name and region, without an address", () => {
    expect(buildSearchQuery({ name: "Café Beispiel" }, undefined)).toBe("Café Beispiel");
    expect(buildSearchQuery({ name: "Café Beispiel" }, "Berlin, Germany")).toBe(
      "Café Beispiel, Berlin, Germany"
    );
  });
});

describe("map URLs", () => {
  it("encodes umlauts, spaces, ampersands and hashes", () => {
    const place = { name: "Bär & Söhne #1", address: "Müllerstraße 5" };
    expect(buildAppleMapsUrl(place, "Köln")).toBe(
      "https://maps.apple.com/?q=B%C3%A4r%20%26%20S%C3%B6hne%20%231&address=M%C3%BCllerstra%C3%9Fe%205%2C%20K%C3%B6ln"
    );
    expect(buildGoogleMapsUrl(buildSearchQuery(place, "Köln"))).toBe(
      "https://www.google.com/maps/search/?api=1&query=B%C3%A4r%20%26%20S%C3%B6hne%20%231%2C%20M%C3%BCllerstra%C3%9Fe%205%2C%20K%C3%B6ln"
    );
  });

  it("puts the region into q when there is no address, and omits address then", () => {
    expect(buildAppleMapsUrl({ name: "Café Beispiel" }, "Berlin, Germany")).toBe(
      "https://maps.apple.com/?q=Caf%C3%A9%20Beispiel%2C%20Berlin%2C%20Germany"
    );
    expect(buildAppleMapsUrl({ name: "Café Beispiel" }, undefined)).toBe(
      "https://maps.apple.com/?q=Caf%C3%A9%20Beispiel"
    );
  });

  it("encodes the characters encodeURIComponent leaves open", () => {
    expect(buildGoogleMapsUrl("a!b'c(d)e*f")).toBe(
      "https://www.google.com/maps/search/?api=1&query=a%21b%27c%28d%29e%2Af"
    );
  });
});

describe("placesFromArgs", () => {
  it("builds the wire shape", () => {
    expect(
      placesFromArgs({
        title: "Cafés in Kreuzberg",
        region: "Berlin, Germany",
        places: [{ name: "Café Beispiel", address: "Musterstraße 1, 10999 Berlin", note: "Ruhig" }]
      })
    ).toEqual({
      title: "Cafés in Kreuzberg",
      region: "Berlin, Germany",
      places: [
        {
          name: "Café Beispiel",
          address: "Musterstraße 1, 10999 Berlin",
          note: "Ruhig",
          searchQuery: "Café Beispiel, Musterstraße 1, 10999 Berlin, Germany",
          appleMapsUrl:
            "https://maps.apple.com/?q=Caf%C3%A9%20Beispiel&address=Musterstra%C3%9Fe%201%2C%2010999%20Berlin%2C%20Germany",
          googleMapsUrl:
            "https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20Beispiel%2C%20Musterstra%C3%9Fe%201%2C%2010999%20Berlin%2C%20Germany"
        }
      ]
    });
  });

  it("omits absent title and region and is undefined without a place", () => {
    expect(placesFromArgs({ places: ["Café Beispiel"] })).not.toHaveProperty("title");
    expect(placesFromArgs({ places: [] })).toBeUndefined();
    expect(placesFromArgs({ title: "Nur Titel" })).toBeUndefined();
  });
});

describe("placesToolPresentationFields", () => {
  it("adds places for show_places only", () => {
    expect(
      placesToolPresentationFields("show_places", { places: ["Café Beispiel"] })
    ).toHaveProperty("places.places.0.name", "Café Beispiel");
    expect(placesToolPresentationFields("draft_email", { places: ["Café Beispiel"] })).toEqual({});
    expect(placesToolPresentationFields("show_places", {})).toEqual({});
  });
});

describe("buildGeocodeQueries", () => {
  it("leads with the address plus the region it lacks, then falls back to name and region", () => {
    expect(
      buildGeocodeQueries(
        { name: "Café Beispiel", address: "Musterstraße 1, 10999 Berlin" },
        "Berlin, Germany"
      )
    ).toEqual(["Musterstraße 1, 10999 Berlin, Germany", "Café Beispiel, Berlin, Germany"]);
  });

  it("asks once when there is no address or the queries coincide", () => {
    expect(buildGeocodeQueries({ name: "Bar Muster" }, "Berlin")).toEqual(["Bar Muster, Berlin"]);
    expect(buildGeocodeQueries({ name: "Bar Muster" }, undefined)).toEqual(["Bar Muster"]);
    expect(buildGeocodeQueries({ name: "Rathaus", address: "Rathaus" }, undefined)).toEqual([
      "Rathaus"
    ]);
  });
});
