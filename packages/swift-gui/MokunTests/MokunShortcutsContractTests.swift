import Foundation
import XCTest
@testable import Mokun

/// Client half of `contracts/shortcuts.json`; Tauri's `shortcuts-contract.test.ts`
/// asserts the same table.
final class MokunShortcutsContractTests: XCTestCase {
    private struct Contract: Decodable {
        let shortcuts: [Entry]
        let help: [HelpEntry]
    }

    private struct Entry: Decodable {
        let id: String
        let title: String
        let menuTitle: String
        let menuTitleOn: String?
        let key: String
        let menu: String
        let order: Int
        let rebindable: Bool?
    }

    private struct HelpEntry: Decodable {
        let menuTitle: String
    }

    private var root: URL {
        URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
    }

    private func contract() throws -> Contract {
        try JSONDecoder().decode(Contract.self, from: Data(contentsOf: root.appendingPathComponent("contracts/shortcuts.json")))
    }

    /// "x|cmd,shift" -> "mod+shift+x" (modifier order mod, ctrl, alt, shift).
    private func neutral(_ spec: String) -> String {
        let parts = spec.split(separator: "|", maxSplits: 1).map(String.init)
        let mods = Set(parts[1].split(separator: ",").map(String.init))
        let order = [("cmd", "mod"), ("ctrl", "ctrl"), ("opt", "alt"), ("shift", "shift")]
        return (order.filter { mods.contains($0.0) }.map(\.1) + [parts[0]]).joined(separator: "+")
    }

    private var fixedIds: [String: MokunFixedShortcut] { ["designFit": .designFit] }

    func testHotKeyIdsAreTheContractsRebindableShortcuts() throws {
        let ids = try contract().shortcuts.filter { $0.rebindable != false }.map(\.id)
        XCTAssertEqual(Set(MokunHotKeyID.allCases.map(\.rawValue)), Set(ids))
        XCTAssertEqual(MokunHotKeyID.allCases.count, ids.count)
    }

    func testTitlesAndDefaultKeysMatchTheContract() throws {
        for entry in try contract().shortcuts {
            if let id = MokunHotKeyID(rawValue: entry.id) {
                XCTAssertEqual(id.title, entry.title, entry.id)
                XCTAssertEqual(neutral(id.defaultSpec), entry.key, entry.id)
            } else if let fixed = fixedIds[entry.id] {
                XCTAssertEqual(neutral(fixed.spec), entry.key, entry.id)
                XCTAssertEqual(entry.rebindable, false, entry.id)
            } else {
                XCTFail("no Swift shortcut for \(entry.id)")
            }
        }
    }

    /// The menu a shortcut sits in is the `CommandGroup` / `CommandMenu` its button is declared in.
    private func menuPlacements() throws -> [String: [String]] {
        let source = try String(contentsOf: root.appendingPathComponent("packages/swift-gui/Mokun/App/MokunMenuCommands.swift"), encoding: .utf8)
        let end = source.range(of: "private extension View")?.lowerBound ?? source.endIndex
        let body = String(source[..<end])
        let markers: [(String, String)] = [
            ("CommandGroup(replacing: .appSettings)", "app"),
            ("CommandGroup(replacing: .newItem)", "file"),
            ("CommandGroup(before: .sidebar)", "view"),
            ("CommandGroup(replacing: .sidebar)", "view"),
            ("CommandMenu(\"Chat\")", "chat"),
            ("CommandGroup(replacing: .help)", "help")
        ]
        let found = markers.compactMap { marker, menu in body.range(of: marker).map { ($0.lowerBound, menu) } }
            .sorted { $0.0 < $1.0 }
        var placements: [String: [String]] = [:]
        let tokens = try NSRegularExpression(pattern: #"\.applyHotKey\(\.(\w+)\)|MokunFixedShortcut\.designFit\.keyboardShortcut"#)
        for (index, start) in found.enumerated() {
            let stop = index + 1 < found.count ? found[index + 1].0 : body.endIndex
            let block = String(body[start.0..<stop])
            for match in tokens.matches(in: block, range: NSRange(block.startIndex..., in: block)) {
                let id = Range(match.range(at: 1), in: block).map { String(block[$0]) } ?? "designFit"
                placements[start.1, default: []].append(id)
            }
        }
        return placements
    }

    func testMenuPlacementAndOrderMatchTheContract() throws {
        let shortcuts = try contract().shortcuts
        let placements = try menuPlacements()
        for menu in Set(shortcuts.map(\.menu)) {
            let expected = shortcuts.filter { $0.menu == menu }.sorted { $0.order < $1.order }.map(\.id)
            XCTAssertEqual(placements[menu], expected, "menu \(menu)")
        }
        XCTAssertEqual(Set(placements.keys).subtracting(["help"]), Set(shortcuts.map(\.menu)))
    }

    func testMenuTitlesAreTheContractsLiterals() throws {
        let source = try String(contentsOf: root.appendingPathComponent("packages/swift-gui/Mokun/App/MokunMenuCommands.swift"), encoding: .utf8)
        for entry in try contract().shortcuts {
            XCTAssertTrue(source.contains("\"\(entry.menuTitle)\""), "\(entry.id): \(entry.menuTitle)")
            if let on = entry.menuTitleOn { XCTAssertTrue(source.contains("\"\(on)\""), entry.id) }
        }
    }

    func testHelpMenuFollowsTheContractOrder() throws {
        let source = try String(contentsOf: root.appendingPathComponent("packages/swift-gui/Mokun/App/MokunMenuCommands.swift"), encoding: .utf8)
        let help = try XCTUnwrap(source.range(of: "CommandGroup(replacing: .help)"))
        let block = String(source[help.upperBound...])
        let titles = try contract().help.map(\.menuTitle)
        let positions = titles.map { block.range(of: "Button(\"\($0)\")")?.lowerBound }
        XCTAssertFalse(positions.contains { $0 == nil }, "a Help item is missing")
        XCTAssertEqual(positions.compactMap { $0 }, positions.compactMap { $0 }.sorted())
    }
}
