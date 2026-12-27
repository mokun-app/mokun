import MokunGUIKit
import Foundation
import MapKit
import Observation

struct PlaceCoordinate: Equatable, Sendable {
    let latitude: Double
    let longitude: Double
}

/// A camera target in plain numbers (testable without MapKit values).
struct PlaceMapRegion: Equatable, Sendable {
    let center: PlaceCoordinate
    let latitudeSpan: Double
    let longitudeSpan: Double

    /// Smallest span shown (~1 km), so a single pin never zooms to street level.
    static let minimumSpan = 0.012
    /// Margin around the outermost pins, as a share of their spread.
    static let fitPadding = 1.5

    static func fitting(_ coordinates: [PlaceCoordinate]) -> PlaceMapRegion? {
        guard let first = coordinates.first else { return nil }
        var minLat = first.latitude, maxLat = first.latitude
        var minLon = first.longitude, maxLon = first.longitude
        for coordinate in coordinates {
            minLat = min(minLat, coordinate.latitude)
            maxLat = max(maxLat, coordinate.latitude)
            minLon = min(minLon, coordinate.longitude)
            maxLon = max(maxLon, coordinate.longitude)
        }
        return PlaceMapRegion(
            center: PlaceCoordinate(latitude: (minLat + maxLat) / 2, longitude: (minLon + maxLon) / 2),
            latitudeSpan: max((maxLat - minLat) * fitPadding, minimumSpan),
            longitudeSpan: max((maxLon - minLon) * fitPadding, minimumSpan)
        )
    }

    /// Centered on one pin, closer than the overview but never past the minimum span.
    func focused(on coordinate: PlaceCoordinate) -> PlaceMapRegion {
        PlaceMapRegion(
            center: coordinate,
            latitudeSpan: max(latitudeSpan * 0.4, Self.minimumSpan),
            longitudeSpan: max(longitudeSpan * 0.4, Self.minimumSpan)
        )
    }

    var mapKitRegion: MKCoordinateRegion {
        MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: center.latitude, longitude: center.longitude),
            span: MKCoordinateSpan(latitudeDelta: latitudeSpan, longitudeDelta: longitudeSpan)
        )
    }
}

struct PlacePin: Identifiable, Equatable, Sendable {
    let index: Int
    let coordinate: PlaceCoordinate

    var id: Int { index }
}

enum PlaceSearchOutcome: Equatable, Sendable {
    case found(PlaceCoordinate)
    case notFound
    /// Network / throttling: worth another try on the next appearance, never cached.
    case failed
}

/// Resolves one `searchQuery`; `near` biases the search toward places already found.
typealias PlaceSearch = @Sendable (_ query: String, _ near: PlaceCoordinate?) async -> PlaceSearchOutcome

/// Process-wide memory of resolved queries: scrolling a card out of the
/// viewport and back (a fresh view, a fresh model) never searches again.
@MainActor
final class PlaceCoordinateCache {
    static let shared = PlaceCoordinateCache()

    private var entries: [String: PlaceCoordinate?] = [:]
    private var order: [String] = []
    private let capacity: Int

    init(capacity: Int = 400) {
        self.capacity = capacity
    }

    /// `.some(nil)` is a remembered "no result".
    func entry(for query: String) -> PlaceCoordinate?? {
        entries[query]
    }

    func store(_ coordinate: PlaceCoordinate?, for query: String) {
        if entries.updateValue(coordinate, forKey: query) == nil { order.append(query) }
        while order.count > capacity {
            entries.removeValue(forKey: order.removeFirst())
        }
    }
}

/// Geocodes the places of one `show_places` card and drives its map camera.
/// One model per card; the cache outlives it.
@MainActor
@Observable
final class PlacesMapModel {
    enum Phase: Equatable {
        case idle, resolving, done
    }

    private(set) var places: [PlacePresentation]
    private(set) var phase: Phase = .idle
    /// Place index → coordinate, for the places that resolved.
    private(set) var coordinates: [Int: PlaceCoordinate] = [:]
    private(set) var selectedIndex: Int?
    /// `AppSettings.mapLookupOnline`: off means no search at all and no map, only the list.
    private(set) var lookupEnabled: Bool

    @ObservationIgnored private let search: PlaceSearch
    @ObservationIgnored private let cache: PlaceCoordinateCache
    @ObservationIgnored private let slot = LatestTaskSlot()
    /// A search failed (network, throttling): the next appearance tries again.
    @ObservationIgnored private var hasFailedSearch = false

    init(
        places: [PlacePresentation],
        lookupEnabled: Bool = true,
        cache: PlaceCoordinateCache = .shared,
        search: @escaping PlaceSearch = PlacesMapModel.mapKitSearch
    ) {
        self.places = places
        self.lookupEnabled = lookupEnabled
        self.cache = cache
        self.search = search
        adoptCached()
    }

    /// Pins in list order.
    var pins: [PlacePin] {
        coordinates.keys.sorted().compactMap { index in
            coordinates[index].map { PlacePin(index: index, coordinate: $0) }
        }
    }

    var fitRegion: PlaceMapRegion? {
        PlaceMapRegion.fitting(pins.map(\.coordinate))
    }

    /// Where the camera should be: on the selected place, else over all pins.
    var cameraTarget: PlaceMapRegion? {
        guard let fit = fitRegion else { return nil }
        if let selectedIndex, let coordinate = coordinates[selectedIndex] {
            return fit.focused(on: coordinate)
        }
        return fit
    }

    var isResolving: Bool { phase == .resolving }
    /// The map area collapses once every search finished without a single pin.
    var showsMap: Bool { lookupEnabled && (!coordinates.isEmpty || phase != .done) }

    func resolve() {
        guard lookupEnabled, !slot.isRunning, phase != .done || hasFailedSearch else { return }
        hasFailedSearch = false
        phase = .resolving
        slot.start { [weak self] isCurrent in await self?.resolveAll(isCurrent: isCurrent) }
    }

    func setLookupEnabled(_ enabled: Bool) {
        guard enabled != lookupEnabled else { return }
        lookupEnabled = enabled
        if enabled {
            resolve()
        } else {
            cancelPendingWork()
        }
    }

    /// Returns once the running search (if any) has finished.
    func settled() async {
        await slot.waitUntilIdle()
    }

    func adopt(_ next: [PlacePresentation]) {
        guard next != places else { return }
        slot.cancel()
        places = next
        coordinates = [:]
        selectedIndex = nil
        phase = .idle
        hasFailedSearch = false
        adoptCached()
        resolve()
    }

    /// A tap on the selected row selects nothing (the camera returns to the overview).
    func toggleSelection(_ index: Int) {
        selectedIndex = selectedIndex == index ? nil : index
    }

    func cancelPendingWork() {
        slot.cancel()
        if phase == .resolving { phase = .idle }
    }

    private func adoptCached() {
        for (index, place) in places.enumerated() {
            if case .some(.some(let coordinate)) = cache.entry(for: place.searchQuery) {
                coordinates[index] = coordinate
            }
        }
        if places.allSatisfy({ cache.entry(for: $0.searchQuery) != nil }) { phase = .done }
    }

    private func resolveAll(isCurrent: @MainActor () -> Bool) async {
        var near = pins.first?.coordinate
        for (index, place) in places.enumerated() {
            if !isCurrent() { return }
            if let known = cache.entry(for: place.searchQuery) {
                if let coordinate = known {
                    coordinates[index] = coordinate
                    near = near ?? coordinate
                }
                continue
            }
            switch await search(place.searchQuery, near) {
            case .found(let coordinate):
                if !isCurrent() { return }
                cache.store(coordinate, for: place.searchQuery)
                coordinates[index] = coordinate
                near = near ?? coordinate
            case .notFound:
                if !isCurrent() { return }
                cache.store(nil, for: place.searchQuery)
            case .failed:
                if isCurrent() { hasFailedSearch = true }
            }
        }
        if isCurrent() { phase = .done }
    }

    nonisolated static func mapKitSearch(query: String, near: PlaceCoordinate?) async -> PlaceSearchOutcome {
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = query
        request.resultTypes = [.pointOfInterest, .address]
        if let near {
            request.region = MKCoordinateRegion(
                center: CLLocationCoordinate2D(latitude: near.latitude, longitude: near.longitude),
                span: MKCoordinateSpan(latitudeDelta: 0.5, longitudeDelta: 0.5)
            )
        }
        do {
            let response = try await MKLocalSearch(request: request).start()
            guard let item = response.mapItems.first else { return .notFound }
            let coordinate = item.location.coordinate
            return .found(PlaceCoordinate(latitude: coordinate.latitude, longitude: coordinate.longitude))
        } catch let error as MKError where error.code == .placemarkNotFound {
            return .notFound
        } catch {
            return .failed
        }
    }
}
