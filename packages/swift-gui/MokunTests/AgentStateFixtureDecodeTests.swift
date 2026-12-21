import XCTest
@testable import Mokun

final class AgentStateFixtureDecodeTests: XCTestCase {
    func testMacStateFixtureDecodesAsAgentState() throws {
        let state = try PreviewFixtures.decodeAgentState()
        XCTAssertFalse(state.sessionId.isEmpty)
        XCTAssertEqual(state.currentView, "chat")
        XCTAssertFalse(state.generating)
        XCTAssertEqual(state.generationPhase, "idle")
        XCTAssertTrue(state.messages.isEmpty)
        XCTAssertNotNil(state.harnessObservability)
        XCTAssertNotNil(state.chatThinkingCapabilities)
        XCTAssertEqual(state.activeModel, "preview-model.gguf")
    }

    func testResolvedThinkingLevelDecodesAndIsOptional() throws {
        let state = try PreviewFixtures.decodeAgentState()
        XCTAssertEqual(state.chatThinkingEffective, "on")
        var json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any]
        )
        json.removeValue(forKey: "chatThinkingEffective")
        let older = try JSONDecoder().decode(
            AgentState.self,
            from: JSONSerialization.data(withJSONObject: json)
        )
        XCTAssertNil(older.chatThinkingEffective)
        XCTAssertNotNil(older.chatThinkingCapabilities)
    }

    func testIncognitoDecodesAndDefaultsOff() throws {
        // Snapshots from runtimes without the field are ordinary chats.
        XCTAssertFalse(try PreviewFixtures.decodeAgentState().incognito)
        var json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any]
        )
        json["incognito"] = true
        let state = try JSONDecoder().decode(
            AgentState.self,
            from: JSONSerialization.data(withJSONObject: json)
        )
        XCTAssertTrue(state.incognito)
    }

    private func decodeFixtureState(providerCatalogStatus: Any?) throws -> AgentState {
        var json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any]
        )
        if let providerCatalogStatus { json["providerCatalogStatus"] = providerCatalogStatus }
        return try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: json))
    }

    func testUnavailableModelsDecodeAndDefaultToEmptyWhenAbsent() throws {
        var json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any]
        )
        func decode() throws -> AgentState {
            try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: json))
        }
        XCTAssertEqual(try decode().unavailableModels, [])
        json["unavailableModels"] = [["provider": "openrouter", "model": "vendor/retired:free"]]
        XCTAssertEqual(
            try decode().unavailableModels,
            [UnavailableModelRef(provider: "openrouter", model: "vendor/retired:free")]
        )
        json["unavailableModels"] = "malformed"
        XCTAssertEqual(try decode().unavailableModels, [])
    }

    func testProviderCatalogStatusDefaultsToEmptyWhenAbsent() throws {
        // Older runtimes do not send the field.
        XCTAssertEqual(try decodeFixtureState(providerCatalogStatus: nil).providerCatalogStatus, [])
    }

    func testProviderCatalogStatusDecodesRows() throws {
        let rows: [[String: Any]] = [
            [
                "provider": "lmstudio", "isDefault": true, "state": "unreachable", "modelCount": 3,
                "catalogFetchedAt": 1_700_000_000_000.0, "lastCheckedAt": 1_700_000_100_000.0,
                "lastError": "connect ECONNREFUSED 127.0.0.1:1234", "nextRetryAt": 1_700_000_160_000.0
            ],
            [
                "provider": "openai", "isDefault": false, "state": "ok", "modelCount": 12,
                "catalogFetchedAt": 1_700_000_000_000.0, "lastCheckedAt": NSNull(),
                "lastError": NSNull(), "nextRetryAt": NSNull()
            ]
        ]
        let decoded = try decodeFixtureState(providerCatalogStatus: rows).providerCatalogStatus
        XCTAssertEqual(decoded.map(\.provider), ["lmstudio", "openai"])
        XCTAssertEqual(decoded[0].state, .unreachable)
        XCTAssertTrue(decoded[0].isDefault)
        XCTAssertEqual(decoded[0].lastError, "connect ECONNREFUSED 127.0.0.1:1234")
        XCTAssertEqual(decoded[0].catalogFetchedDate, Date(timeIntervalSince1970: 1_700_000_000))
        XCTAssertEqual(decoded[1].state, .ok)
        XCTAssertNil(decoded[1].lastError)
        XCTAssertNil(decoded[1].nextRetryAt)
        XCTAssertEqual(ProviderCatalogPresentation.unreachableDefault(decoded)?.provider, "lmstudio")
    }

    func testProviderCatalogStatusUnknownStateReadsAsUnchecked() throws {
        let rows: [[String: Any]] = [[
            "provider": "lmstudio", "isDefault": true, "state": "quarantined", "modelCount": 0,
            "catalogFetchedAt": NSNull(), "lastCheckedAt": NSNull(), "lastError": NSNull(), "nextRetryAt": NSNull()
        ]]
        let decoded = try decodeFixtureState(providerCatalogStatus: rows).providerCatalogStatus
        XCTAssertEqual(decoded.count, 1)
        XCTAssertEqual(decoded[0].state, .unchecked)
        XCTAssertNil(ProviderCatalogPresentation.unreachableDefault(decoded))
    }

    func testProviderCatalogChipTextNamesAgeOfTheShownList() {
        let now = Date(timeIntervalSince1970: 1_700_007_200)
        func row(_ state: ProviderCatalogStatusRow.State, fetched: Double?) -> ProviderCatalogStatusRow {
            ProviderCatalogStatusRow(
                provider: "lmstudio", isDefault: true, state: state, modelCount: 3,
                catalogFetchedAt: fetched, lastCheckedAt: nil, lastError: nil, nextRetryAt: nil
            )
        }
        let relative = RelativeDateTimeFormatter()
        relative.unitsStyle = .full
        let twoHoursAgo = relative.localizedString(for: Date(timeIntervalSince1970: 1_700_000_000), relativeTo: now)
        XCTAssertEqual(
            ProviderCatalogPresentation.chipText(row(.stale, fetched: 1_700_000_000_000), now: now),
            String(localized: "Reachable")
        )
        XCTAssertEqual(
            ProviderCatalogPresentation.chipText(row(.unreachable, fetched: 1_700_000_000_000), now: now),
            String(localized: "Offline · list from \(twoHoursAgo)")
        )
        XCTAssertEqual(
            ProviderCatalogPresentation.chipText(row(.unreachable, fetched: nil), now: now),
            String(localized: "Offline")
        )
        XCTAssertEqual(
            ProviderCatalogPresentation.chipText(row(.unchecked, fetched: nil), now: now),
            String(localized: "Not checked")
        )
    }

    func testListSessionsFixtureDecodesSummaries() throws {
        let sessions = try PreviewFixtures.decodeSessionSummaries()
        XCTAssertGreaterThanOrEqual(sessions.count, 1)
        XCTAssertFalse(sessions[0].id.isEmpty)
        XCTAssertNotNil(sessions[0].title)
        XCTAssertNil(sessions[0].origin)
        let run = try XCTUnwrap(sessions.first { $0.origin != nil })
        XCTAssertEqual(run.origin?.agent, "morning-digest")
        XCTAssertEqual(run.origin?.trigger, "schedule")
        XCTAssertEqual(run.openedAt, "2026-03-02T07:05:00.000Z")
    }
}

/// A full frame replaces the state wholesale; the history views key off
/// `historyEpoch`, so it must move only when a row (or the chat) did.
@MainActor
final class FullFrameHistoryTests: XCTestCase {
    private func row(_ order: Int, _ text: String) -> StoreMessage {
        let role = order.isMultiple(of: 2) ? "assistant" : "user"
        let json = "{\"id\":\"m\(order)\",\"order\":\(order),\"role\":\"\(role)\",\"text\":\"\(text)\",\"createdAt\":\(order)}"
        return try! JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
    }

    /// A fresh decode per frame, as the socket delivers one.
    private func deliver(_ frame: AgentState) async throws {
        let wire = try JSONDecoder().decode(AgentState.self, from: JSONEncoder().encode(frame))
        MokunAPIService.shared.applyFullState(wire)
        await Task { @MainActor in }.value
    }

    func testFrameCarryingOnlyLiveFieldsKeepsTheEpoch() async throws {
        let service = MokunAPIService.shared
        service.pendingSwitchSessionId = nil
        var frame = try PreviewFixtures.decodeAgentState()
        frame.sessionId = "s-full-frame"
        frame.messages = (1...4).map { row($0, "row \($0)") }
        try await deliver(frame)
        let epoch = service.historyEpoch

        frame.generating = true
        frame.todos = [TodoItem(id: "t1", content: "write", status: "pending")]
        try await deliver(frame)
        XCTAssertEqual(service.historyEpoch, epoch, "no row changed")
        XCTAssertEqual(service.currentState?.todos.count, 1, "the live fields still land")
        XCTAssertEqual(service.transcriptFacts.todoCount, 1)

        frame.messages[3] = row(4, "row 4 edited")
        try await deliver(frame)
        XCTAssertGreaterThan(service.historyEpoch, epoch, "a rewritten row moves it")
        let afterEdit = service.historyEpoch

        frame.sessionId = "s-other-chat"
        try await deliver(frame)
        XCTAssertGreaterThan(service.historyEpoch, afterEdit, "another chat always does")
    }

    func testRowsAreComparedAcrossTheWholeTranscript() async throws {
        let service = MokunAPIService.shared
        service.pendingSwitchSessionId = nil
        var frame = try PreviewFixtures.decodeAgentState()
        frame.sessionId = "s-whole-transcript"
        frame.messages = (1...40).map { row($0, "row \($0)") }
        try await deliver(frame)
        let epoch = service.historyEpoch

        // Far outside the sampled tail `messagesRevision` looks at.
        frame.messages[1] = row(2, "row 2 rewritten")
        try await deliver(frame)
        XCTAssertGreaterThan(service.historyEpoch, epoch)
    }
}

/// Static guard for the observation accessors. A field read through an accessor
/// that its patch group does not wake would silently stop updating its view.
///
/// It matches direct member access on the accessor expression
/// (`currentState?.gitStrip`, optional chaining and line breaks included) in the
/// code of every file under `Mokun/`, after comments and string-literal text are
/// blanked (interpolations stay code). A value copied out first
/// (`let state = api.currentState`) is not followed. The service and the patch
/// plane are exempt: they define the accessors.
final class ObservationAccessorGuardTests: XCTestCase {
    private static let transcriptFields = ["messages", "todos", "transcriptOlderAvailable"]

    /// Moved fields must not be read through `currentState`; transcript fields
    /// must not be read through `chromeState`.
    @MainActor
    private static func movedFields() -> [String] {
        AgentStatePatchPlane.Group.allCases
            .filter { $0 != .state && $0 != .transcript }
            .flatMap { AgentStatePatchPlane.keys(in: $0) }
            .filter { !$0.hasSuffix("Delta") && !$0.hasSuffix("Append") }
            .sorted()
    }

    private static func pattern(_ accessor: String, _ fields: [String]) -> NSRegularExpression {
        // swiftlint:disable:next force_try
        try! NSRegularExpression(pattern: "\\b\(accessor)\\)?\\s*\\??\\s*\\.\\s*(\(fields.joined(separator: "|")))\\b")
    }

    /// Code with comments and string-literal text replaced by spaces; the code
    /// inside interpolations is kept. Nested block comments, multi-line and raw
    /// (`#"…"#`) strings are handled.
    static func codeOnly(_ text: String) -> String {
        let c = Array(text)
        var out = c.map { $0 == "\n" ? Character("\n") : " " }
        func starts(_ s: String, at i: Int) -> Bool { i + s.count <= c.count && String(c[i..<i + s.count]) == s }
        /// Copies code up to the `)` that closes an interpolation; returns its index.
        func copyInterpolation(from start: Int) -> Int {
            var j = start
            var depth = 0
            while j < c.count {
                if c[j] == "(" { depth += 1 } else if c[j] == ")" {
                    if depth == 0 { return j }
                    depth -= 1
                }
                out[j] = c[j]
                j += 1
            }
            return j
        }
        var i = 0
        while i < c.count {
            if starts("//", at: i) {
                while i < c.count, c[i] != "\n" { i += 1 }
                continue
            }
            if starts("/*", at: i) {
                var depth = 0
                repeat {
                    if starts("/*", at: i) { depth += 1; i += 2 } else if starts("*/", at: i) { depth -= 1; i += 2 } else { i += 1 }
                } while depth > 0 && i < c.count
                continue
            }
            var hashes = 0
            while i + hashes < c.count, c[i + hashes] == "#" { hashes += 1 }
            if i + hashes < c.count, c[i + hashes] == "\"" {
                let quotes = starts("\"\"\"", at: i + hashes) ? 3 : 1
                let close = String(repeating: "\"", count: quotes) + String(repeating: "#", count: hashes)
                let interpolation = "\\" + String(repeating: "#", count: hashes) + "("
                var j = i + hashes + quotes
                while j < c.count {
                    if starts(close, at: j) { j += close.count; break }
                    if starts(interpolation, at: j) { j = copyInterpolation(from: j + interpolation.count) + 1; continue }
                    j += (hashes == 0 && c[j] == "\\") ? 2 : 1
                }
                i = j
                continue
            }
            out[i] = c[i]
            i += 1
        }
        return String(out)
    }

    @MainActor
    func testTheScanIgnoresCommentsAndStringsAndSeesCode() {
        let regexes = [
            Self.pattern("currentState", Self.movedFields()),
            Self.pattern("chromeState", Self.transcriptFields)
        ]
        func hits(_ source: String) -> Int {
            let code = Self.codeOnly(source)
            return regexes.reduce(0) { $0 + $1.numberOfMatches(in: code, range: NSRange(code.startIndex..., in: code)) }
        }
        XCTAssertEqual(hits("let s = api.currentState?.gitStrip"), 1)
        XCTAssertEqual(hits("let s = (api.currentState)?\n    .browserPane"), 1)
        XCTAssertEqual(hits("api.chromeState?.messages.count"), 1)
        XCTAssertEqual(hits("api.chromeState?.generating"), 0)
        XCTAssertEqual(hits("api.currentState?.messages"), 0, "transcript fields belong to currentState")
        XCTAssertEqual(hits("// api.currentState?.gitStrip\n/* a /* nested */ api.currentState?.gitStrip */ let x = 1"), 0)
        XCTAssertEqual(hits(##"let s = "api.currentState?.gitStrip \" x" + #"api.currentState?.gitStrip \#" x"#"##), 0)
        XCTAssertEqual(hits(#"let s = "n: \(api.currentState?.gitStrip)""#), 1, "interpolations are code")
        XCTAssertEqual(hits("let s = \"\"\"\n api.currentState?.gitStrip\n \"\"\"\nlet t = api.currentState?.gitStrip"), 1)
    }

    @MainActor
    func testNoReaderTakesAFieldFromTheWrongAccessor() throws {
        // A rename of a field must fail here, not quietly disable the scan.
        let labels = Set(Mirror(reflecting: try PreviewFixtures.decodeAgentState()).children.compactMap(\.label))
        for field in Self.movedFields() + Self.transcriptFields {
            XCTAssertTrue(labels.contains(field), "\(field) is no longer an AgentState field — update the guard")
        }
        let regexes = [
            ("currentState", Self.pattern("currentState", Self.movedFields())),
            ("chromeState", Self.pattern("chromeState", Self.transcriptFields))
        ]

        let sources = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("Mokun")
        let files = try XCTUnwrap(FileManager.default.enumerator(at: sources, includingPropertiesForKeys: nil))
        var scanned = 0
        var uses: [String: Int] = [:]
        for case let file as URL in files where file.pathExtension == "swift" {
            let name = file.lastPathComponent
            if name.hasPrefix("MokunAPIService") || name == "AgentStatePatchPlane.swift" { continue }
            let code = Self.codeOnly(try String(contentsOf: file, encoding: .utf8))
            scanned += 1
            for (accessor, regex) in regexes {
                if code.contains(accessor) { uses[accessor, default: 0] += 1 }
                let hit = regex.firstMatch(in: code, range: NSRange(code.startIndex..., in: code))
                XCTAssertNil(hit, "\(name) reads a field through \(accessor), which its patch group does not wake")
            }
        }
        // An accessor rename must fail here too, not leave the scan matching nothing.
        XCTAssertGreaterThan(scanned, 100, "the scan found the sources")
        XCTAssertGreaterThan(uses["currentState", default: 0], 5)
        XCTAssertGreaterThan(uses["chromeState", default: 0], 2)
    }
}
