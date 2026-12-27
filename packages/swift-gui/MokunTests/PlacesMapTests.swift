import MokunGUIKit
import XCTest
@testable import Mokun

private let cafe = PlaceCoordinate(latitude: 52.4990, longitude: 13.4180)
private let bakery = PlaceCoordinate(latitude: 52.5010, longitude: 13.4260)

/// Wire decoding of `presentation.places`, the camera fit and the resolver model
/// (search injected, so no MapKit call happens here).
@MainActor
final class PlacesMapTests: XCTestCase {

    private actor SearchLog {
        private(set) var calls: [(query: String, near: PlaceCoordinate?)] = []
        func record(_ query: String, _ near: PlaceCoordinate?) { calls.append((query, near)) }
        var queries: [String] { calls.map(\.query) }
    }

    private func place(_ name: String, query: String? = nil) -> PlacePresentation {
        PlacePresentation(
            name: name,
            searchQuery: query ?? "\(name), Berlin",
            appleMapsUrl: "https://maps.apple.com/?q=\(name)",
            googleMapsUrl: "https://www.google.com/maps/search/?api=1&query=\(name)"
        )
    }

    func testPresentationDecodesCardAndOptionalFields() throws {
        let json = #"""
        {"kind":"tool","phase":"completed","title":"Showed places","summary":"","icon":"tool",
         "places":{"title":"Cafés in Kreuzberg","region":"Berlin, Germany","places":[
           {"name":"Café Beispiel","address":"Musterstraße 1, 10999 Berlin","note":"Ruhig, guter Filterkaffee",
            "searchQuery":"Café Beispiel, Musterstraße 1, 10999 Berlin",
            "appleMapsUrl":"https://maps.apple.com/?q=Caf%C3%A9%20Beispiel",
            "googleMapsUrl":"https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20Beispiel"},
           {"name":"Bäckerei Muster","searchQuery":"Bäckerei Muster, Berlin, Germany",
            "appleMapsUrl":"https://maps.apple.com/?q=B","googleMapsUrl":"https://www.google.com/maps/search/?api=1&query=B"}]}}
        """#
        let decoded = try JSONDecoder().decode(MessagePresentation.self, from: Data(json.utf8))
        let places = try XCTUnwrap(decoded.places)
        XCTAssertEqual(places.title, "Cafés in Kreuzberg")
        XCTAssertEqual(places.places.count, 2)
        XCTAssertEqual(places.places[0].address, "Musterstraße 1, 10999 Berlin")
        XCTAssertNil(places.places[1].address)
        XCTAssertNil(places.places[1].note)
        XCTAssertNil(decoded.followUps)
    }

    func testRowWithPlacesIsOutlineMaterial() throws {
        let json = #"""
        {"id":"p1","role":"tool","text":"t","createdAt":1,"order":2,"toolName":"anything","toolCallId":"c1",
         "presentation":{"kind":"tool","phase":"completed","title":"x","summary":"","icon":"tool",
         "places":{"places":[{"name":"Café Beispiel","searchQuery":"q","appleMapsUrl":"https://maps.apple.com/?q=q","googleMapsUrl":"https://www.google.com/maps/search/?api=1&query=q"}]}}}
        """#
        let message = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
        XCTAssertTrue(message.isOutlineRow)
        guard case .places(let places)? = OutlineRowPresentation(message: message)?.kind else {
            return XCTFail("expected a places outline row")
        }
        XCTAssertEqual(places.places.first?.name, "Café Beispiel")
    }

    func testFitRegionPadsTheSpreadAndNeverZoomsPastTheMinimumSpan() throws {
        XCTAssertNil(PlaceMapRegion.fitting([]))
        let single = try XCTUnwrap(PlaceMapRegion.fitting([cafe]))
        XCTAssertEqual(single.center, cafe)
        XCTAssertEqual(single.latitudeSpan, PlaceMapRegion.minimumSpan)

        let both = try XCTUnwrap(PlaceMapRegion.fitting([cafe, PlaceCoordinate(latitude: 52.60, longitude: 13.50)]))
        XCTAssertEqual(both.center.latitude, 52.5495, accuracy: 1e-9)
        XCTAssertEqual(both.latitudeSpan, 0.101 * PlaceMapRegion.fitPadding, accuracy: 1e-9)
        let focused = both.focused(on: cafe)
        XCTAssertEqual(focused.center, cafe)
        XCTAssertLessThan(focused.latitudeSpan, both.latitudeSpan)
    }

    func testResolvesEveryPlaceInOrderAndBiasesLaterSearchesNearTheFirstHit() async {
        let log = SearchLog()
        let results = ["Café Beispiel, Berlin": cafe, "Bäckerei Muster, Berlin": bakery]
        let model = PlacesMapModel(
            places: [place("Café Beispiel"), place("Bäckerei Muster")],
            cache: PlaceCoordinateCache()
        ) { query, near in
            await log.record(query, near)
            return results[query].map(PlaceSearchOutcome.found) ?? .notFound
        }
        model.resolve()
        XCTAssertTrue(model.isResolving)
        await model.settled()

        XCTAssertEqual(model.phase, .done)
        XCTAssertEqual(model.pins.map(\.index), [0, 1])
        let calls = await log.calls
        XCTAssertNil(calls[0].near)
        XCTAssertEqual(calls[1].near, cafe)
        XCTAssertEqual(model.cameraTarget, PlaceMapRegion.fitting([cafe, bakery]))
    }

    func testAnotherModelOverTheSameCacheNeverSearchesAgain() async {
        let log = SearchLog()
        let cache = PlaceCoordinateCache()
        let search: PlaceSearch = { query, near in
            await log.record(query, near)
            return query.hasPrefix("Unbekannt") ? .notFound : .found(cafe)
        }
        let places = [place("Café Beispiel"), place("Unbekannt")]
        let first = PlacesMapModel(places: places, cache: cache, search: search)
        first.resolve()
        await first.settled()
        let searched = await log.queries.count
        XCTAssertEqual(searched, 2)

        let second = PlacesMapModel(places: places, cache: cache, search: search)
        XCTAssertEqual(second.phase, .done, "a fully cached card needs no resolving phase")
        XCTAssertEqual(second.pins.map(\.index), [0])
        second.resolve()
        await second.settled()
        let after = await log.queries.count
        XCTAssertEqual(after, 2)
    }

    func testMapAreaCollapsesWhenNothingResolvesAndKeepsTheList() async {
        let model = PlacesMapModel(places: [place("Unbekannt")], cache: PlaceCoordinateCache()) { _, _ in .notFound }
        XCTAssertTrue(model.showsMap, "the shimmer shows until the searches finish")
        model.resolve()
        await model.settled()
        XCTAssertFalse(model.showsMap)
        XCTAssertEqual(model.places.count, 1)
        XCTAssertNil(model.cameraTarget)
    }

    func testFailedSearchIsNotCachedAndRetriesOnTheNextAppearance() async {
        let cache = PlaceCoordinateCache()
        let attempts = SearchLog()
        let model = PlacesMapModel(places: [place("Café Beispiel")], cache: cache) { query, near in
            await attempts.record(query, near)
            let count = await attempts.calls.count
            return count == 1 ? .failed : .found(cafe)
        }
        model.resolve()
        await model.settled()
        XCTAssertTrue(model.pins.isEmpty)
        XCTAssertTrue(cache.entry(for: "Café Beispiel, Berlin") == nil, "a failure is not remembered")

        model.resolve()
        await model.settled()
        XCTAssertEqual(model.pins.map(\.index), [0])
        let total = await attempts.calls.count
        XCTAssertEqual(total, 2)
    }

    func testCancelOnDisappearLeavesTheModelReadyToResolveAgain() async {
        let model = PlacesMapModel(places: [place("Café Beispiel")], cache: PlaceCoordinateCache()) { _, _ in
            try? await Task.sleep(for: .seconds(30))
            return .failed
        }
        model.resolve()
        model.cancelPendingWork()
        XCTAssertEqual(model.phase, .idle)
        await model.settled()
        XCTAssertTrue(model.pins.isEmpty)
    }

    func testSelectingARowFocusesTheMapAndSelectingItAgainReturnsToTheOverview() async {
        let model = PlacesMapModel(places: [place("Café Beispiel"), place("Bäckerei Muster")], cache: PlaceCoordinateCache()) { query, _ in
            .found(query.hasPrefix("Café") ? cafe : bakery)
        }
        model.resolve()
        await model.settled()
        let overview = model.cameraTarget

        model.toggleSelection(1)
        XCTAssertEqual(model.cameraTarget?.center, bakery)
        XCTAssertNotEqual(model.cameraTarget, overview)

        model.toggleSelection(1)
        XCTAssertEqual(model.cameraTarget, overview)
    }

    private func decodeSettings(extra: String) throws -> AppSettings {
        let json = """
        {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,
         "requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,
         "maxImageSizeMb":8,"defaultModel":"local","docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,
         "cavemanLevel":"off","toonOutput":"off","toonDelimiter":",","sessionAutoSave":true,
         "sessionPath":"","maxContextMessages":80,"skillsEnabled":true\(extra)}
        """
        return try JSONDecoder().decode(AppSettings.self, from: Data(json.utf8))
    }

    func testMapLookupSettingIsOnWhenAbsentAndFollowsTheWire() throws {
        XCTAssertTrue(try decodeSettings(extra: "").mapLookupOnline)
        XCTAssertFalse(try decodeSettings(extra: #","mapLookupOnline":false"#).mapLookupOnline)
        XCTAssertTrue(try decodeSettings(extra: #","mapLookupOnline":true"#).mapLookupOnline)
        let encoded = try JSONEncoder().encode(try decodeSettings(extra: #","mapLookupOnline":false"#))
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        XCTAssertEqual(object["mapLookupOnline"] as? Bool, false, "the toggle is saved under the runtime's key")
    }

    func testLookupOffNeverSearchesAndHidesTheMapButKeepsTheList() async {
        let log = SearchLog()
        let model = PlacesMapModel(
            places: [place("Café Beispiel"), place("Bäckerei Muster")],
            lookupEnabled: false,
            cache: PlaceCoordinateCache()
        ) { query, near in
            await log.record(query, near)
            return .found(cafe)
        }
        model.resolve()
        await model.settled()
        let searched = await log.queries
        XCTAssertTrue(searched.isEmpty)
        XCTAssertFalse(model.showsMap)
        XCTAssertTrue(model.pins.isEmpty)
        XCTAssertEqual(model.places.count, 2)

        model.adopt([place("Café Beispiel"), place("Kiosk Muster")])
        await model.settled()
        let afterAdopt = await log.queries
        XCTAssertTrue(afterAdopt.isEmpty, "a changed card does not search either")
    }

    func testSwitchingLookupOnResolvesAndSwitchingItOffStopsTheMap() async {
        let log = SearchLog()
        let model = PlacesMapModel(places: [place("Café Beispiel")], lookupEnabled: false, cache: PlaceCoordinateCache()) { query, near in
            await log.record(query, near)
            return .found(cafe)
        }
        model.setLookupEnabled(true)
        await model.settled()
        XCTAssertEqual(model.pins.map(\.index), [0])
        XCTAssertTrue(model.showsMap)

        model.setLookupEnabled(false)
        XCTAssertFalse(model.showsMap)
        let searched = await log.queries.count
        XCTAssertEqual(searched, 1)
    }

    func testCachedCoordinatesDoNotShowAMapWhileLookupIsOff() {
        let cache = PlaceCoordinateCache()
        cache.store(cafe, for: "Café Beispiel, Berlin")
        let model = PlacesMapModel(places: [place("Café Beispiel")], lookupEnabled: false, cache: cache)
        XCTAssertFalse(model.showsMap)
    }

    func testCacheEvictsTheOldestEntryBeyondItsCapacity() {
        let cache = PlaceCoordinateCache(capacity: 2)
        cache.store(cafe, for: "a")
        cache.store(nil, for: "b")
        cache.store(bakery, for: "c")
        XCTAssertTrue(cache.entry(for: "a") == nil)
        XCTAssertTrue(cache.entry(for: "b") != nil, "a remembered no-result is an entry")
        XCTAssertEqual(cache.entry(for: "c"), .some(bakery))
    }
}
