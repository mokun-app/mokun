import MokunGUIKit
import XCTest
@testable import Mokun

final class GenerationIdlePhraseTests: XCTestCase {
    private let referenceDate = Date(timeIntervalSince1970: 1_798_329_600)

    func testSubmitTopicPicksItsPoolInEitherMode() {
        let chat = generationIdlePhrase(at: referenceDate, mode: .chat, submitTopic: .bug)
        XCTAssertEqual(chat, generationIdlePhrase(at: referenceDate, mode: .code, submitTopic: .bug))
        XCTAssertFalse(chatGeneralPhrases.contains(chat), "a bug submit must not read the general pool")
        XCTAssertFalse(codeGeneralPhrases.contains(chat), "a bug submit must not read the general pool")
    }

    func testResearchHasNoWorkingLinePoolOfItsOwn() {
        XCTAssertEqual(
            generationIdlePhrase(at: referenceDate, mode: .chat, submitTopic: .research),
            generationIdlePhrase(at: referenceDate, mode: .chat)
        )
    }

    // Membership + determinism instead of exact strings: the selected index is
    // hash % phrases.count, so pinning one phrase breaks every time someone
    // adds a phrase to the pool.
    func testChatModeUsesChatFallbackPhrase() {
        let phrase = generationIdlePhrase(at: referenceDate, mode: .chat)
        XCTAssertTrue(chatGeneralPhrases.contains(phrase), "not a chat phrase: \(phrase)")
        XCTAssertEqual(
            phrase,
            generationIdlePhrase(at: referenceDate, mode: .chat),
            "same date must yield the same phrase"
        )
        XCTAssertFalse(chatGeneralPhrases.contains(String(localized: "Inference in progress…")))
        XCTAssertFalse(chatGeneralPhrases.contains(String(localized: "Tokens aligning meaningfully…")))
        XCTAssertFalse(chatGeneralPhrases.contains(String(localized: "Loading curiosity…")))
    }

    func testCodeModeUsesCodeFallbackPhrase() {
        let phrase = generationIdlePhrase(at: referenceDate, mode: .code)
        XCTAssertTrue(codeGeneralPhrases.contains(phrase), "not a code phrase: \(phrase)")
        XCTAssertEqual(
            phrase,
            generationIdlePhrase(at: referenceDate, mode: .code),
            "same date must yield the same phrase"
        )
    }

    // MARK: Shared fixtures (contracts/idle-phrase-picker.json and idle-phrase-pools.json)

    func testPickerAgreesWithTheSharedVectors() throws {
        let contract = try sharedContract("idle-phrase-picker")
        XCTAssertEqual(contract["cycleSeconds"] as? Double, generationIdlePhraseCycleDuration)
        let topicSeeds = try XCTUnwrap(contract["topicSeeds"] as? [String: Int])
        for (topic, seed) in topicSeeds {
            XCTAssertEqual(stablePhraseSeed(topic), seed, topic)
        }
        let vectors = try XCTUnwrap(contract["vectors"] as? [[String: Int]])
        XCTAssertFalse(vectors.isEmpty)
        for vector in vectors {
            let second = try XCTUnwrap(vector["epochSecond"])
            let index = generationPhraseIndex(
                at: Date(timeIntervalSince1970: TimeInterval(second)),
                count: try XCTUnwrap(vector["poolSize"]),
                seed: try XCTUnwrap(vector["seed"])
            )
            XCTAssertEqual(index, vector["index"], "\(vector)")
        }
    }

    func testPoolsEqualTheSharedPools() throws {
        let contract = try sharedContract("idle-phrase-pools")
        let pools = try XCTUnwrap(contract["pools"] as? [String: [String]])
        let mac: [String: [String]] = [
            "chatGeneral": chatGeneralPhrases, "codeGeneral": codeGeneralPhrases,
            "creative": creativePhrases, "explain": explainPhrases, "debug": debugPhrases,
            "design": designPhrases, "data": dataPhrases, "plan": planPhrases,
            "communication": communicationPhrases, "math": mathPhrases, "recipe": recipePhrases,
            "travel": travelPhrases, "health": healthPhrases, "music": musicPhrases,
            "performance": performancePhrases, "test": testPhrases, "ai": aiPhrases
        ]
        XCTAssertEqual(Set(pools.keys), Set(mac.keys))
        for (name, phrases) in mac {
            XCTAssertEqual(phrases, pools[name], name)
        }
    }

    // MARK: The running call

    func testStatusNamesTheActiveCallElseTheLastRunningOne() {
        let first = call("c1", title: "Reading", subtitle: "notes.md", phase: .running)
        let second = call("c2", title: "Searching", subtitle: nil, phase: .running)
        let done = call("c3", title: "Listed", subtitle: nil, phase: .completed)
        XCTAssertEqual(liveRunningCall(in: [first, second, done], activeToolCallId: "c1")?.id, "c1")
        XCTAssertEqual(liveRunningCall(in: [first, second, done], activeToolCallId: "c3")?.id, "c2")
        XCTAssertEqual(liveRunningCall(in: [first, second], activeToolCallId: nil)?.id, "c2")
        XCTAssertNil(liveRunningCall(in: [done], activeToolCallId: "c3"))
        XCTAssertEqual(TurnHeaderLine.call(first), "Reading notes.md")
    }

    private func call(_ id: String, title: String, subtitle: String?, phase: PresentationPhase) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: id, kind: .tool, phase: phase, title: title, summary: "", subtitle: subtitle, icon: .read,
            reasoning: nil, toolCallId: id, toolName: "workspace_read", argsPreview: nil, startedAt: 1
        )
    }
}
