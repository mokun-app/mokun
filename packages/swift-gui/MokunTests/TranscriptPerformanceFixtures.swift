import Foundation
@testable import Mokun

/// Deterministic generator (SplitMix64) so every run renders the same invented transcript.
struct PerfRandom {
    private var state: UInt64
    init(seed: UInt64) { state = seed }

    mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }

    mutating func pick<T>(_ items: [T]) -> T { items[Int(next() % UInt64(items.count))] }
    mutating func int(_ range: ClosedRange<Int>) -> Int {
        range.lowerBound + Int(next() % UInt64(range.count))
    }
}

/// Invented content only: a fictional garden-planner app, no real chats or paths.
enum PerfFixtures {
    private static let words = [
        "planner", "garden", "bed", "seedling", "schedule", "watering", "compost", "harvest", "layout", "sensor",
        "reminder", "calendar", "season", "frost", "template", "export", "import", "summary", "warning", "bucket",
        "module", "request", "response", "handler", "queue", "cache", "index", "render", "update", "widget"
    ]
    private static let verbs = ["tracks", "merges", "validates", "renders", "schedules", "caches", "exports", "groups"]
    private static let languages = ["swift", "typescript", "python", "json", "bash"]

    static func sentence(_ rng: inout PerfRandom) -> String {
        let count = rng.int(8...18)
        var parts = (0..<count).map { _ in rng.pick(words) }
        parts.insert(rng.pick(verbs), at: min(2, parts.count))
        let text = parts.joined(separator: " ")
        return text.prefix(1).uppercased() + text.dropFirst() + "."
    }

    static func paragraph(_ rng: inout PerfRandom) -> String {
        var sentences = (0..<rng.int(3...6)).map { _ in sentence(&rng) }
        sentences[0] = "**" + rng.pick(words) + "** " + sentences[0]
        sentences[sentences.count - 1] += " See `" + rng.pick(words) + "_" + rng.pick(words) + "()`."
        return sentences.joined(separator: " ")
    }

    private static func codeFence(_ rng: inout PerfRandom) -> String {
        let lines = (0..<rng.int(6...14)).map { index in
            "    let \(rng.pick(words))\(index) = \(rng.pick(verbs))(\(rng.int(0...999)))  // \(sentence(&rng))"
        }
        return "```\(rng.pick(languages))\n" + lines.joined(separator: "\n") + "\n```"
    }

    private static func table(_ rng: inout PerfRandom) -> String {
        let rows = (0..<rng.int(3...6)).map { _ in
            "| \(rng.pick(words)) | \(rng.int(1...400)) | \(rng.pick(verbs)) |"
        }
        return (["| name | count | action |", "| --- | ---: | --- |"] + rows).joined(separator: "\n")
    }

    private static func list(_ rng: inout PerfRandom) -> String {
        (0..<rng.int(3...7)).map { _ in "- \(sentence(&rng))" }.joined(separator: "\n")
    }

    /// Headings, paragraphs, lists, code fences and tables until `bytes` is reached.
    static func markdown(_ rng: inout PerfRandom, bytes: Int) -> String {
        var out = ""
        var section = 0
        while out.utf8.count < bytes {
            section += 1
            out += "## Step \(section): \(rng.pick(words)) \(rng.pick(words))\n\n"
            out += paragraph(&rng) + "\n\n" + list(&rng) + "\n\n" + paragraph(&rng) + "\n\n"
            if section % 2 == 0 { out += codeFence(&rng) + "\n\n" }
            if section % 3 == 0 { out += table(&rng) + "\n\n" }
        }
        return out
    }

    // MARK: - Wire shapes

    static func message(
        id: String, order: Int, role: String, text: String, extra: [String: Any] = [:]
    ) -> [String: Any] {
        var base: [String: Any] = [
            "id": id, "order": order, "role": role, "text": text, "createdAt": 1_700_000_000_000.0 + Double(order) * 1000
        ]
        base.merge(extra) { _, new in new }
        return base
    }

    static func step(id: String, title: String, phase: String = "completed") -> [String: Any] {
        [
            "id": id, "kind": "tool", "phase": phase, "title": title, "summary": title, "icon": "read",
            "toolName": "workspace_read", "toolCallId": "call_\(id)", "startedAt": 1_700_000_000_000.0
        ]
    }

    static func turn(id: String, steps: Int) -> [String: Any] {
        [
            "turnId": id, "startedAt": 1_700_000_000_000.0,
            "steps": (0..<steps).map { step(id: "\(id)_s\($0)", title: "Read plan_\($0).md") }
        ]
    }

    static func toolMessage(id: String, order: Int) -> [String: Any] {
        message(id: id, order: order, role: "tool", text: "ok", extra: [
            "toolName": "workspace_read", "toolCallId": "call_\(id)",
            "presentation": [
                "kind": "tool", "phase": "completed", "title": "Read notes.md", "summary": "Read notes.md",
                "icon": "read"
            ] as [String: Any]
        ])
    }

    /// Alternating user/assistant rows; every third assistant row carries a finished tool rail.
    static func transcript(
        prefix: String, rows: Int, assistantBytes: Int, seed: UInt64
    ) -> [[String: Any]] {
        var rng = PerfRandom(seed: seed)
        return (0..<rows).map { index in
            let order = index + 1
            if index % 2 == 0 {
                return message(id: "\(prefix)_m\(order)", order: order, role: "user", text: sentence(&rng))
            }
            let extra: [String: Any] = index % 6 == 1 ? ["turnPresentation": turn(id: "\(prefix)_t\(order)", steps: 3)] : [:]
            return message(
                id: "\(prefix)_m\(order)", order: order, role: "assistant",
                text: markdown(&rng, bytes: assistantBytes), extra: extra
            )
        }
    }

    /// A complete `state` payload on the real wire shape: the preview fixture with chat fields replaced.
    static func stateJSON(sessionId: String, messages: [[String: Any]], extra: [String: Any] = [:]) throws -> [String: Any] {
        var json = try jsonObject(PreviewFixtures.data(named: "state"))
        json["sessionId"] = sessionId
        json["messages"] = messages
        json.merge(extra) { _, new in new }
        return json
    }

    private static func jsonObject(_ data: Data) throws -> [String: Any] {
        guard let json = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw PreviewFixtureError.missingResource(name: "state.json object")
        }
        return json
    }

    static func envelope(_ type: String, _ data: [String: Any]) -> String {
        let bytes = (try? JSONSerialization.data(withJSONObject: ["type": type, "data": data])) ?? Data()
        return String(decoding: bytes, as: UTF8.self)
    }

    static func sessionRows(count: Int) -> [SessionSummary] {
        var rng = PerfRandom(seed: 7)
        return (0..<count).map { index in
            SessionSummary(
                id: "list_\(index)", title: sentence(&rng).prefix(48).description,
                updatedAt: 1_700_000_000_000.0 - Double(index) * 60_000, messageCount: rng.int(2...80),
                projectName: "garden-planner-demo", workspaceRoot: "/tmp/mokun-preview-workspace"
            )
        }
    }
}

/// The three transcript shapes the chat-switch scenario compares (sizes are wire bytes of text).
enum PerfShape: String, CaseIterable {
    case manyRows120x600KB
    case longTail40rows600KBLast
    case single1_5MB

    func messages(prefix: String, seed: UInt64) -> [[String: Any]] {
        var rng = PerfRandom(seed: seed)
        switch self {
        case .manyRows120x600KB:
            return PerfFixtures.transcript(prefix: prefix, rows: 120, assistantBytes: 10_000, seed: seed)
        case .longTail40rows600KBLast:
            var rows = PerfFixtures.transcript(prefix: prefix, rows: 39, assistantBytes: 3_000, seed: seed)
            rows.append(PerfFixtures.message(
                id: "\(prefix)_big", order: 40, role: "assistant",
                text: PerfFixtures.markdown(&rng, bytes: 600_000)
            ))
            return rows
        case .single1_5MB:
            return [
                PerfFixtures.message(id: "\(prefix)_q", order: 1, role: "user", text: "Write the full handbook."),
                PerfFixtures.message(
                    id: "\(prefix)_big", order: 2, role: "assistant",
                    text: PerfFixtures.markdown(&rng, bytes: 1_500_000)
                )
            ]
        }
    }
}

// MARK: - Streaming frames

enum PerfFrameKind: String, CaseIterable {
    /// `streamingTextAppend` only (the streaming-only fast path).
    case append
    /// `streamingTextAppend` + `liveTurnDelta`.
    case appendLive
    /// `messagesDelta` with one new row.
    case delta
    /// Full `state` frame, transcript unchanged, `todos` changed (the unpatchable_field fallback).
    case full
}

struct PerfFrame {
    let kind: PerfFrameKind
    let text: String
}

enum PerfStream {
    /// Chat state of a turn in flight: a trailing user row, a running rail step, empty streaming text.
    /// With an `activeTool` the chat resolves a visible generation status, which is what makes the
    /// live answer row render while text streams.
    static func liveFields(activeTool: String? = nil) -> [String: Any] {
        var fields: [String: Any] = [
            "generating": true, "isLoading": true, "generationPhase": "working", "streamingText": "",
            "liveTurnPresentation": PerfFixtures.turn(id: "turn_live", steps: 1)
        ]
        if let activeTool { fields["activeTool"] = activeTool }
        return fields
    }

    static func liveTranscript(_ rows: [[String: Any]]) -> [[String: Any]] {
        let order = rows.count + 1
        return rows + [PerfFixtures.message(id: "live_user", order: order, role: "user", text: "Continue with the next bed.")]
    }

    /// `count` wire frames in the mix 70 / 20 / 5 / 5 percent, deterministic for `seed`.
    static func frames(
        sessionId: String, transcript: [[String: Any]], count: Int, seed: UInt64, activeTool: String? = nil
    ) throws -> (frames: [PerfFrame], streamedText: String) {
        var rng = PerfRandom(seed: seed)
        var rows = transcript
        var streamed = ""
        var steps = (PerfFixtures.turn(id: "turn_live", steps: 1)["steps"] as? [[String: Any]]) ?? []
        var frames: [PerfFrame] = []
        for index in 0..<count {
            let roll = rng.int(0...99)
            let chunk = String(PerfFixtures.sentence(&rng).prefix(40)) + " "
            switch roll {
            case 0..<70:
                streamed += chunk
                frames.append(PerfFrame(kind: .append, text: PerfFixtures.envelope("statePatch", ["streamingTextAppend": chunk])))
            case 70..<90:
                streamed += chunk
                let step = PerfFixtures.step(id: "live_step_\(index)", title: "Read notes_\(index).md")
                steps.append(step)
                let delta: [String: Any] = ["turnId": "turn_live", "upsertSteps": [step], "startedAt": 1_700_000_000_000.0]
                frames.append(PerfFrame(kind: .appendLive, text: PerfFixtures.envelope(
                    "statePatch", ["streamingTextAppend": chunk, "liveTurnDelta": delta]
                )))
            case 90..<95:
                let row = PerfFixtures.toolMessage(id: "live_tool_\(index)", order: rows.count + 1)
                rows.append(row)
                frames.append(PerfFrame(kind: .delta, text: PerfFixtures.envelope(
                    "statePatch", ["messagesDelta": ["upsert": [row]]]
                )))
            default:
                var live = liveFields(activeTool: activeTool)
                live["streamingText"] = streamed
                live["liveTurnPresentation"] = ["turnId": "turn_live", "startedAt": 1_700_000_000_000.0, "steps": steps]
                live["todos"] = [["id": "todo_\(index)", "content": "Water bed \(index)", "status": "pending"]]
                let data = try PerfFixtures.stateJSON(sessionId: sessionId, messages: rows, extra: live)
                frames.append(PerfFrame(kind: .full, text: PerfFixtures.envelope("state", data)))
            }
        }
        return (frames, streamed)
    }
}
