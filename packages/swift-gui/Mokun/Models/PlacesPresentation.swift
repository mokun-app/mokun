import Foundation

/// One place of a `show_places` card. `searchQuery` is what the Mac hands to
/// `MKLocalSearch`; both map URLs are built by the runtime
/// (`agent/presentation/places.ts`), never by a client.
struct PlacePresentation: Codable, Hashable {
    let name: String
    var address: String? = nil
    var note: String? = nil
    let searchQuery: String
    let appleMapsUrl: String
    let googleMapsUrl: String
}

/// `show_places` row (`presentation.places`): drawn as a map card, never as a rail step.
struct PlacesPresentation: Codable, Hashable {
    var title: String? = nil
    var region: String? = nil
    let places: [PlacePresentation]
}
