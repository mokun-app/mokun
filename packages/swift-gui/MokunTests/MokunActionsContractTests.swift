import Foundation
import XCTest
@testable import Mokun

/// Client half of `contracts/ui-actions.json`; Tauri's `ui-actions.test.ts`
/// asserts the same table.
final class MokunActionsContractTests: XCTestCase {
    private struct Contract: Decodable {
        let actions: [Entry]
        let glyphs: [Glyph]
    }

    private struct Glyph: Decodable {
        let id: String
        let symbol: String
    }

    private struct Entry: Decodable {
        let id: String
        let label: String
        let symbol: String
        let on: Pressed?
    }

    private struct Pressed: Decodable {
        let label: String
        let symbol: String
    }

    private func contract() throws -> Contract {
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/ui-actions.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: root))
    }

    func testEveryContractActionHasASwiftActionAndViceVersa() throws {
        let contractIds = try contract().actions.map(\.id)
        XCTAssertEqual(Set(MokunAction.all.map(\.id)), Set(contractIds))
        XCTAssertEqual(MokunAction.all.count, contractIds.count)
    }

    func testActionsMatchTheSharedContract() throws {
        for entry in try contract().actions {
            guard let action = MokunAction.all.first(where: { $0.id == entry.id }) else {
                XCTFail("no Swift action for \(entry.id)")
                continue
            }
            XCTAssertEqual(action.label.key, entry.label, entry.id)
            XCTAssertEqual(action.symbol, entry.symbol, entry.id)
            XCTAssertEqual(action.on?.label.key, entry.on?.label, "\(entry.id) on label")
            XCTAssertEqual(action.on?.symbol, entry.on?.symbol, "\(entry.id) on symbol")
        }
    }

    func testIconOnlyConceptsMatchTheSharedContract() throws {
        let glyphs = try contract().glyphs
        XCTAssertEqual(Set(MokunAction.glyphs.keys), Set(glyphs.map(\.id)))
        for glyph in glyphs {
            XCTAssertEqual(MokunAction.glyphs[glyph.id], glyph.symbol, glyph.id)
        }
    }

    func testToggleStateSelectsTheOnWording() {
        XCTAssertEqual(MokunAction.paneFill.label(isOn: true).key, "Show the chat")
        XCTAssertEqual(MokunAction.paneFill.label(isOn: false).key, "Fill the window")
        XCTAssertEqual(MokunAction.designExport.label(isOn: true).key, "Export")
    }
}

/// Client half of `bars` in `contracts/ui-actions.json`; Tauri's `ui-actions.test.ts` and
/// `DesignPreviewBar.contract.test.tsx` assert the same table and width cases.
final class MokunBarsContractTests: XCTestCase {
    private struct AnyKey: CodingKey {
        let stringValue: String
        let intValue: Int? = nil
        init(_ value: String) { stringValue = value }
        init?(stringValue: String) { self.stringValue = stringValue }
        init?(intValue: Int) { return nil }
    }

    private struct Step: Decodable {
        let id: String
        let below: Double?
    }

    private struct Expected: Decodable, Equatable {
        let visible: [String]
        let folded: [String]
        let iconsOnly: Bool
        let modesIconsOnly: Bool
        let compactPrimary: Bool
    }

    private struct Case: Decodable {
        let name: String
        let width: Double?
        let present: [String]
        let expected: Expected
    }

    private struct Bar: Decodable {
        let start: [String]?
        let leading: [String]
        let field: String?
        let modes: [String]?
        let buttons: [String]
        let primary: String
        let overflow: [String]
        let trailing: [String]
        let menus: [String: [String]]
        let optional: [String]
        let maxVisible: Int
        let iconsBelow: Double
        let modesIconsBelow: Double?
        let compactBelow: Double
        let fold: [Step]
        let foldForm: [String: String]?
        let foldInto: [String: String]?
        let cases: [Case]
    }

    private struct Bars: Decodable {
        let slots: [String]
        let bars: [String: Bar]

        init(from decoder: Decoder) throws {
            let container = try decoder.container(keyedBy: AnyKey.self)
            slots = try container.decode([String].self, forKey: AnyKey("slots"))
            var decoded: [String: Bar] = [:]
            for key in container.allKeys where key.stringValue != "slots" {
                decoded[key.stringValue] = try container.decode(Bar.self, forKey: key)
            }
            bars = decoded
        }
    }

    private struct File: Decodable {
        let actions: [ActionId]
        let bars: Bars
    }

    private struct ActionId: Decodable {
        let id: String
    }

    private func contract() throws -> File {
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/ui-actions.json")
        return try JSONDecoder().decode(File.self, from: Data(contentsOf: root))
    }

    func testEveryContractBarHasASwiftBarAndViceVersa() throws {
        XCTAssertEqual(Set(MokunBar.all.map(\.id)), Set(try contract().bars.bars.keys))
        XCTAssertEqual(Set(MokunBar.slots), Set(try contract().bars.slots))
    }

    func testBarsMatchTheSharedContract() throws {
        for (id, bar) in try contract().bars.bars {
            guard let table = MokunBar.all.first(where: { $0.id == id }) else {
                XCTFail("no Swift bar for \(id)")
                continue
            }
            XCTAssertEqual(table.start, bar.start ?? [], "\(id) start")
            XCTAssertEqual(table.leading, bar.leading, "\(id) leading")
            XCTAssertEqual(table.field, bar.field, "\(id) field")
            XCTAssertEqual(table.modes, bar.modes ?? [], "\(id) modes")
            XCTAssertEqual(table.buttons, bar.buttons, "\(id) buttons")
            XCTAssertEqual(table.primary, bar.primary, "\(id) primary")
            XCTAssertEqual(table.overflow, bar.overflow, "\(id) overflow")
            XCTAssertEqual(table.trailing, bar.trailing, "\(id) trailing")
            XCTAssertEqual(table.menus, bar.menus, "\(id) menus")
            XCTAssertEqual(table.optional, bar.optional, "\(id) optional")
            XCTAssertEqual(table.maxVisible, bar.maxVisible, "\(id) maxVisible")
            XCTAssertEqual(table.iconsBelow, bar.iconsBelow, "\(id) iconsBelow")
            XCTAssertEqual(table.modesIconsBelow, bar.modesIconsBelow, "\(id) modesIconsBelow")
            XCTAssertEqual(table.compactBelow, bar.compactBelow, "\(id) compactBelow")
            XCTAssertEqual(table.fold.map(\.id), bar.fold.map(\.id), "\(id) fold order")
            XCTAssertEqual(table.fold.map(\.below), bar.fold.map(\.below), "\(id) fold widths")
            XCTAssertEqual(table.foldForm, bar.foldForm ?? [:], "\(id) fold forms")
            XCTAssertEqual(table.foldInto, bar.foldInto ?? [:], "\(id) fold hosts")
        }
    }

    func testBarsNameOnlyActionsAndSlotsAndFoldTheirButtonsInOrder() throws {
        let file = try contract()
        let known = Set(file.actions.map(\.id)).union(file.bars.slots)
        for (id, bar) in file.bars.bars {
            let all = (bar.start ?? []) + bar.leading + (bar.modes ?? []) + bar.buttons + [bar.primary] + bar.overflow
                + bar.trailing
            XCTAssertTrue(bar.field.map(bar.leading.contains) ?? true, "\(id) the field is a leading entry")
            XCTAssertEqual(all.filter { !known.contains($0) }, [], id)
            XCTAssertEqual(Set(all).count, all.count, "\(id) names an entry twice")
            XCTAssertEqual(bar.fold.first?.id, bar.primary, "\(id) the primary stays longest")
            XCTAssertNil(bar.fold.first?.below, "\(id) the primary never folds")
            let limits = bar.fold.dropFirst().compactMap(\.below)
            XCTAssertEqual(limits, limits.sorted(), id)
            XCTAssertEqual(Set(limits).count, limits.count, id)
            XCTAssertEqual(Set(bar.fold.dropFirst().map(\.id)), Set(bar.buttons), id)
            XCTAssertLessThanOrEqual(bar.maxVisible, 6, id)
        }
    }

    func testWidthCasesResolveAsTheContractSays() throws {
        for (id, bar) in try contract().bars.bars {
            guard let table = MokunBar.all.first(where: { $0.id == id }) else { continue }
            for entry in bar.cases {
                let resolved = table.resolve(width: entry.width, present: Set(entry.present))
                XCTAssertEqual(resolved.visible, entry.expected.visible, "\(id): \(entry.name)")
                XCTAssertEqual(resolved.folded, entry.expected.folded, "\(id): \(entry.name)")
                XCTAssertEqual(resolved.iconsOnly, entry.expected.iconsOnly, "\(id): \(entry.name)")
                XCTAssertEqual(resolved.modesIconsOnly, entry.expected.modesIconsOnly, "\(id): \(entry.name)")
                XCTAssertEqual(resolved.compactPrimary, entry.expected.compactPrimary, "\(id): \(entry.name)")
            }
        }
    }

    func testTheOverflowMenuListsTheFoldedButtonsThenTheContractsRows() throws {
        let bar = MokunBar.designPreview
        XCTAssertEqual(
            DesignOverflowMenu.rowIds(folded: ["device", "design.present"], present: []),
            ["device", "design.present", "design.toChat", "design.toCode", MokunAction.pageReload.id])
        XCTAssertEqual(
            DesignOverflowMenu.rowIds(folded: [], present: ["notes", "addToLibrary"]), bar.overflow)
    }

    func testAFoldedDeviceControlHeadsTheZoomMenuUntilTheZoomFoldsToo() {
        let bar = MokunBar.designPreview
        let narrow = bar.resolve(width: 799, present: ["device"])
        XCTAssertEqual(narrow.folded, ["device"])
        XCTAssertEqual(bar.overflowFolded(narrow), [])
        let narrowest = bar.resolve(width: 639, present: ["device"])
        XCTAssertEqual(bar.overflowFolded(narrowest), ["device", "zoom", "design.present"])
    }

    func testTheModesLoseTheirWordsBeforeTheButtonsDo() {
        let bar = MokunBar.designPreview
        XCTAssertFalse(bar.resolve(width: 960, present: []).modesIconsOnly)
        XCTAssertTrue(bar.resolve(width: 959, present: []).modesIconsOnly)
        XCTAssertFalse(bar.resolve(width: 959, present: []).iconsOnly)
        XCTAssertFalse(bar.resolve(width: nil, present: []).modesIconsOnly)
        XCTAssertFalse(MokunBar.canvasPage.resolve(width: 100, present: []).modesIconsOnly)
    }
}

/// The Design bar's two questions: is there a design to act on, and does a device choice mean anything.
@MainActor
final class DesignBarGateTests: XCTestCase {
    func testNothingCanBeActedOnBeforeTheFirstPageOfOnesOwn() {
        XCTAssertNotNil(DesignBarGate.reason(hasPage: false))
        XCTAssertNil(DesignBarGate.reason(hasPage: true))
    }

    func testFixedCanvasesOfferNoDevice() throws {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/design-preview-devices.json")
        let contract = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        XCTAssertEqual(
            Set(try XCTUnwrap(contract["fixedCanvasMedia"] as? [String])), DesignDeviceChoice.fixedCanvasMedia)
        for medium in DesignDeviceChoice.fixedCanvasMedia {
            XCTAssertFalse(DesignDeviceChoice.applies(medium: medium, unitKind: .page, device: "fit"), medium)
        }
        XCTAssertFalse(DesignDeviceChoice.applies(medium: nil, unitKind: .deck, device: "fit"))
        XCTAssertTrue(DesignDeviceChoice.applies(medium: "website", unitKind: .film, device: "fit"))
        XCTAssertTrue(DesignDeviceChoice.applies(medium: nil, unitKind: nil, device: "fit"))
        XCTAssertTrue(DesignDeviceChoice.applies(medium: "document", unitKind: .page, device: "phone"))
    }

    func testEveryExportFormatSaysWhatItIsFor() {
        let purposes = DesignExportFormat.allCases.map(\.purpose)
        XCTAssertFalse(purposes.contains(""))
        XCTAssertEqual(Set(purposes).count, purposes.count)
    }

    func testTheZoomMenuIsTitledWithHowLargeThePageIsDrawn() {
        XCTAssertEqual(DesignZoomMenu.title(zoom: .scale(1.5), shownZoom: nil), DesignCanvasZoom.percent(1.5))
        XCTAssertEqual(
            DesignZoomMenu.title(zoom: .fit, shownZoom: 0.64), DesignPreviewDevice.title(device: "fit", zoom: 0.64))
    }
}

/// Client half of `contracts/destructive-actions.json`; Tauri's
/// `destructive-actions.test.ts` asserts the same table. The wiring check
/// reads the app sources: a destructive `.mokunAlert` must name its action,
/// and every confirm row must be named by one.
final class MokunDestructiveActionsContractTests: XCTestCase {
    private struct Contract: Decodable {
        let actions: [Row]
    }

    private struct Row: Decodable {
        let id: String
        let confirm: Bool
        let clients: [String]?
    }

    private struct Alert {
        let file: String
        let line: Int
        let hasDestructiveButton: Bool
        let actionCase: String?
    }

    private var repoRoot: URL {
        URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
    }

    private func rows() throws -> [Row] {
        let data = try Data(contentsOf: repoRoot.appendingPathComponent("contracts/destructive-actions.json"))
        return try JSONDecoder().decode(Contract.self, from: data).actions
    }

    private func macConfirmIds() throws -> Set<String> {
        Set(try rows().filter { $0.confirm && ($0.clients?.contains("mac") ?? true) }.map(\.id))
    }

    func testTheEnumIsTheMacConfirmRows() throws {
        XCTAssertEqual(Set(MokunDestructiveAction.allCases.map(\.rawValue)), try macConfirmIds())
    }

    func testEveryDestructiveAlertNamesItsAction() throws {
        let alerts = try appAlerts()
        XCTAssertGreaterThan(alerts.count, 20, "the scan found the alerts")
        let unnamed = alerts.filter { $0.hasDestructiveButton && $0.actionCase == nil }
        XCTAssertEqual(unnamed.map { "\($0.file):\($0.line)" }, [])
    }

    func testEveryConfirmRowIsWired() throws {
        var wired = Set(try appAlerts().compactMap(\.actionCase))
        let card = try sourceText("Views/Design/DesignSystemCardOverlays.swift")
        if card.contains("MokunDestructiveAction.designSystemRemove") { wired.insert("designSystemRemove") }
        let missing = MokunDestructiveAction.allCases.filter { !wired.contains("\($0)") }
        XCTAssertEqual(missing.map(\.rawValue), [])
    }

    // MARK: - Source scan

    private var sourceRoot: URL { repoRoot.appendingPathComponent("packages/swift-gui/Mokun") }

    private func sourceText(_ relative: String) throws -> String {
        try String(contentsOf: sourceRoot.appendingPathComponent(relative), encoding: .utf8)
    }

    private func appAlerts() throws -> [Alert] {
        var alerts: [Alert] = []
        guard let files = FileManager.default.enumerator(at: sourceRoot, includingPropertiesForKeys: nil) else { return [] }
        for case let url as URL in files {
            guard url.pathExtension == "swift", url.lastPathComponent != "MokunAlert.swift" else { continue }
            let text = Array(try String(contentsOf: url, encoding: .utf8))
            var at = 0
            while let call = find("mokunAlert(", in: text, from: at) {
                let argsEnd = skipGroup(text, openAt: call - 1)
                var end = argsEnd
                while let next = nextNonSpace(text, from: end), text[next] == "{" || text[next...].starts(with: "message:") {
                    let open = text[next] == "{" ? next : (nextNonSpace(text, from: next + "message:".count) ?? next)
                    guard open < text.count, text[open] == "{" else { break }
                    end = skipGroup(text, openAt: open)
                }
                let args = String(text[call..<argsEnd])
                let whole = String(text[call..<end])
                alerts.append(Alert(
                    file: url.lastPathComponent,
                    line: text[..<call].filter { $0 == "\n" }.count + 1,
                    hasDestructiveButton: whole.contains("role: .destructive"),
                    actionCase: actionCase(in: args)))
                at = argsEnd
            }
        }
        return alerts
    }

    private func actionCase(in args: String) -> String? {
        guard let range = args.range(of: "action: .") else { return nil }
        return String(args[range.upperBound...].prefix { $0.isLetter || $0.isNumber })
    }

    private func find(_ needle: String, in text: [Character], from: Int) -> Int? {
        let pattern = Array(needle)
        guard text.count >= pattern.count, from <= text.count - pattern.count else { return nil }
        for i in from...(text.count - pattern.count)
        where text[i] == pattern[0] && text[i..<(i + pattern.count)].elementsEqual(pattern) {
            return i + pattern.count
        }
        return nil
    }

    private func nextNonSpace(_ text: [Character], from: Int) -> Int? {
        var i = from
        while i < text.count, text[i].isWhitespace { i += 1 }
        return i < text.count ? i : nil
    }

    /// Index just past the group opened at `openAt` (`(` or `{`), skipping strings and comments.
    private func skipGroup(_ text: [Character], openAt: Int) -> Int {
        var depth = 0
        var i = openAt
        while i < text.count {
            let c = text[i]
            if c == "\"" {
                i = skipString(text, quoteAt: i)
                continue
            }
            if c == "/", i + 1 < text.count, text[i + 1] == "/" {
                while i < text.count, text[i] != "\n" { i += 1 }
                continue
            }
            if c == "(" || c == "{" || c == "[" { depth += 1 }
            if c == ")" || c == "}" || c == "]" {
                depth -= 1
                if depth == 0 { return i + 1 }
            }
            i += 1
        }
        return text.count
    }

    private func skipString(_ text: [Character], quoteAt: Int) -> Int {
        var i = quoteAt + 1
        while i < text.count {
            if text[i] == "\\", i + 1 < text.count {
                if text[i + 1] == "(" {
                    i = skipGroup(text, openAt: i + 1)
                } else {
                    i += 2
                }
                continue
            }
            if text[i] == "\"" { return i + 1 }
            i += 1
        }
        return text.count
    }
}

/// `MokunBar.widthForField`: the design bar folds before its page field loses its room
/// (Tauri `ui-bars.test.ts`).
final class MokunBarFieldRoomTests: XCTestCase {
    private let bar = MokunBar.designPreview
    private func layout(_ width: Double) -> MokunBar.Resolved { bar.resolve(width: width, present: []) }

    func testResolvesAtItsOwnWidthWhileNoLayoutIsKnown() {
        XCTAssertEqual(bar.widthForField(width: 980, present: [], besides: [:], fieldMin: 160), 980)
    }

    func testKeepsTheWidestLayoutThatLeavesTheFieldItsMinimum() {
        XCTAssertEqual(
            bar.widthForField(width: 1200, present: [], besides: [layout(1200): 700], fieldMin: 160), 1200)
    }

    func testFoldsToTheNextLayoutWhenTheLabeledOneSqueezesTheField() {
        // At 980 pt the labeled modes leave the field about 110 pt (rendered offscreen).
        var besides = [layout(980): 870.0]
        XCTAssertEqual(bar.widthForField(width: 980, present: [], besides: besides, fieldMin: 160), 959)
        besides[layout(959)] = 640
        XCTAssertEqual(bar.widthForField(width: 980, present: [], besides: besides, fieldMin: 160), 959)
    }

    func testTakesTheNarrowestLayoutWhenNoneLeavesTheMinimum() {
        var besides: [MokunBar.Resolved: Double] = [:]
        for width in [700.0, 699, 639, 559] { besides[layout(width)] = 690 }
        XCTAssertEqual(bar.widthForField(width: 700, present: [], besides: besides, fieldMin: 160), 559)
    }
}
