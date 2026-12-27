import Foundation

/// `presentation.chapter` on the `mark_chapter` tool row (runtime `contracts/presentation-cards.ts`).
public struct ChapterPresentation: Codable, Hashable, Sendable {
    public let title: String
    public var summary: String?

    public init(title: String, summary: String? = nil) {
        self.title = title
        self.summary = summary
    }
}

/// `presentation.sideTask` on the `suggest_side_task` tool row.
public struct SideTaskPresentation: Codable, Hashable, Sendable {
    public let title: String
    public let summary: String
    public let prompt: String
    /// `offered` / `started` / `dismissed`.
    public let status: String
    public var sessionId: String?

    public init(title: String, summary: String, prompt: String, status: String, sessionId: String? = nil) {
        self.title = title
        self.summary = summary
        self.prompt = prompt
        self.status = status
        self.sessionId = sessionId
    }
}

/// `suggest_followups` row (`presentation.followUps`): prompts the user may send
/// next, drawn as chips under the newest turn.
public struct FollowUpsPresentation: Codable, Hashable, Sendable {
    public let suggestions: [String]

    public init(suggestions: [String]) {
        self.suggestions = suggestions
    }
}

/// One place of a `show_places` card. `searchQuery` is what a client hands to its
/// geocoder; both map URLs are built by the runtime (`agent/presentation/places.ts`).
public struct PlacePresentation: Codable, Hashable, Sendable {
    public let name: String
    public var address: String?
    public var note: String?
    public let searchQuery: String
    public let appleMapsUrl: String
    public let googleMapsUrl: String

    public init(
        name: String, address: String? = nil, note: String? = nil, searchQuery: String,
        appleMapsUrl: String, googleMapsUrl: String
    ) {
        self.name = name
        self.address = address
        self.note = note
        self.searchQuery = searchQuery
        self.appleMapsUrl = appleMapsUrl
        self.googleMapsUrl = googleMapsUrl
    }
}

/// `show_places` row (`presentation.places`): drawn as a map card, never as a rail step.
public struct PlacesPresentation: Codable, Hashable, Sendable {
    public var title: String?
    public var region: String?
    public let places: [PlacePresentation]

    public init(title: String? = nil, region: String? = nil, places: [PlacePresentation]) {
        self.title = title
        self.region = region
        self.places = places
    }
}
