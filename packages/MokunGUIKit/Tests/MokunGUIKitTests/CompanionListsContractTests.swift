import XCTest
@testable import MokunGUIKit

/// `contracts/companion-lists.json`, the kit's half: the date groups of the chat list and the library
/// filters. The rows, the project catalog and the drawer are read by `CompanionListsContractTests`
/// in the iPhone app's tests.
final class CompanionListsContractTests: EnglishUITestCase {
    private typealias Json = [String: Any]

    private func table() throws -> Json {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-lists.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Json)
    }

    private func name(_ entry: Json) -> String { entry["name"] as? String ?? entry["path"] as? String ?? "" }

    func testDateBuckets() throws {
        let all = try XCTUnwrap(try table()["dateBuckets"] as? [Json])
        XCTAssertFalse(all.isEmpty)
        let names: [SessionDateBucket: String] = [
            .pinned: "pinned", .today: "today", .yesterday: "yesterday", .previousWeek: "previousWeek", .older: "older"
        ]
        for entry in all {
            var calendar = Calendar(identifier: .gregorian)
            calendar.timeZone = try XCTUnwrap(TimeZone(identifier: entry["timeZone"] as? String ?? "UTC"))
            let now = Date(timeIntervalSince1970: ((entry["nowMs"] as? NSNumber)?.doubleValue ?? 0) / 1000)
            let rows = entry["rows"] as? [Json] ?? []
            let groups = SessionDateBucket.groups(
                rows, now: now, calendar: calendar,
                isPinned: { $0["pinned"] as? Bool ?? false },
                updated: { Date(timeIntervalSince1970: (($0["updatedMs"] as? NSNumber)?.doubleValue ?? 0) / 1000) })
            let got = groups.map { [names[$0.bucket] ?? "", $0.items.map { $0["id"] as? String ?? "" }.joined(separator: ",")] }
            let want = (entry["groups"] as? [Json] ?? []).map {
                [$0["bucket"] as? String ?? "", ($0["ids"] as? [String] ?? []).joined(separator: ",")]
            }
            XCTAssertEqual(got, want, name(entry))
        }
    }

    func testLibraryCategoriesAndFilters() throws {
        let library = try XCTUnwrap(try table()["library"] as? Json)
        let chips = LibraryCategory.chips.map(\.rawValue)
        XCTAssertEqual(chips, library["chips"] as? [String])
        for entry in try XCTUnwrap(library["category"] as? [Json]) {
            XCTAssertEqual(
                LibraryCategory.of(path: entry["path"] as? String ?? "", specKind: entry["specKind"] as? String).rawValue,
                entry["category"] as? String, name(entry))
        }
        for entry in try XCTUnwrap(library["present"] as? [Json]) {
            let categories = (entry["categories"] as? [String] ?? []).compactMap(LibraryCategory.init(rawValue:))
            XCTAssertEqual(LibraryCategory.present(in: categories).map(\.rawValue), entry["chips"] as? [String])
        }
        for entry in try XCTUnwrap(library["filterVisible"] as? [Json]) {
            let c = entry["counts"] as? Json ?? [:]
            let counts = LibraryFileCounts(
                all: (c["all"] as? NSNumber)?.intValue ?? 0, kept: (c["kept"] as? NSNumber)?.intValue ?? 0,
                fromChats: (c["fromChats"] as? NSNumber)?.intValue ?? 0, inContext: (c["inContext"] as? NSNumber)?.intValue ?? 0)
            let selected = try XCTUnwrap(ProjectFilesFilter(rawValue: entry["selected"] as? String ?? ""))
            XCTAssertEqual(
                ProjectFilesFilter.visible(counts: counts, selected: selected).map(\.rawValue),
                entry["visible"] as? [String], name(entry))
        }
    }
}
