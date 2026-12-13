import XCTest
@testable import Mokun

/// The chip's words and its way back per kind of source (`ArtifactProvenance`).
final class ArtifactProvenanceTests: XCTestCase {
    private let world = ArtifactProvenance.World(
        chatProjectIds: ["chat-1"],
        designProjectIds: ["design-1"],
        activeChatProjectId: "chat-1",
        folderExists: { $0 == "/work/mokun-web" }
    )

    private func lineage(_ source: [String: Any]) -> ArtifactLineage {
        let wire: [String: Any] = [
            "source": source,
            "target": ["kind": "design", "ref": "artifacts/x"],
            "at": "2026-03-04T05:06:07.000Z",
        ]
        return ArtifactLineage(wire: wire)!
    }

    func testWordsEachKindOfSourceInPlainLanguage() {
        XCTAssertEqual(
            ArtifactProvenance.text(for: lineage(["kind": "chat", "title": "Pitch Q4"]).source),
            "From your chat “Pitch Q4”")
        XCTAssertEqual(
            ArtifactProvenance.text(for: lineage(["kind": "design", "title": "Landing"]).source),
            "From the design “Landing”")
        XCTAssertEqual(
            ArtifactProvenance.text(for: lineage(["kind": "workspace", "path": "/work/mokun-web"]).source),
            "From your app “mokun-web”")
        XCTAssertEqual(ArtifactProvenance.text(for: lineage(["kind": "library"]).source), "From the library")
    }

    func testDropsTheQuotesWithoutAName() {
        XCTAssertEqual(ArtifactProvenance.text(for: lineage(["kind": "chat"]).source), "From your chat")
        XCTAssertEqual(
            ArtifactProvenance.text(for: lineage(["kind": "design"]).source, copied: true), "Copied from the design")
    }

    func testWordsTheStartOfAHistoryWithTheSameNames() {
        XCTAssertEqual(
            ArtifactProvenance.text(for: lineage(["kind": "chat", "title": "Pitch Q4"]).source, copied: true),
            "Copied from your chat “Pitch Q4”")
    }

    func testLeadsAChatPageBackToItsChatWithThePageNamed() {
        let chip = ArtifactProvenance.make(
            lineage([
                "kind": "chat", "projectId": "chat-1", "sessionId": "s-1", "ref": "artifacts/pitch/index.html",
                "title": "Pitch Q4",
            ]), world: world)
        XCTAssertEqual(chip.route, .chat(projectId: "chat-1", sessionId: "s-1", page: "artifacts/pitch/index.html"))
    }

    func testOpensTheChatWithoutAPinForAUnitFolder() {
        let chip = ArtifactProvenance.make(
            lineage(["kind": "chat", "sessionId": "s-1", "ref": "artifacts/pitch"]), world: world)
        XCTAssertEqual(chip.route, .chat(projectId: "chat-1", sessionId: "s-1", page: nil))
    }

    func testLeadsADesignToTheDesignTab() {
        let chip = ArtifactProvenance.make(
            lineage(["kind": "design", "projectId": "design-1", "title": "Landing"]), world: world)
        XCTAssertEqual(chip.route, .design(projectId: "design-1"))
    }

    func testLeadsAnAppToItsFolderWhileItExists() {
        let chip = ArtifactProvenance.make(
            lineage(["kind": "workspace", "path": "/work/mokun-web", "ref": "site/index.html"]), world: world)
        XCTAssertEqual(chip.route, .workspace(path: "/work/mokun-web", file: "site/index.html"))
    }

    func testSaysAVanishedSourceIsGoneAndOffersNothing() {
        let chat = ArtifactProvenance.make(
            lineage(["kind": "chat", "projectId": "chat-9", "sessionId": "s-1", "title": "Pitch Q4"]), world: world)
        XCTAssertEqual(chat.text, "From your chat “Pitch Q4” (no longer available)")
        XCTAssertNil(chat.route)
        XCTAssertNil(ArtifactProvenance.make(lineage(["kind": "design", "projectId": "design-9"]), world: world).route)
        let app = ArtifactProvenance.make(lineage(["kind": "workspace", "path": "/work/missing"]), world: world)
        XCTAssertNil(app.route)
        XCTAssertTrue(app.text.hasSuffix("(no longer available)"))
    }

    private func facts(_ wire: [String: Any]) -> ArtifactLineageFacts {
        ArtifactLineageFacts(wire: wire)!
    }

    func testOffersTheNewerSourceAsTheWayToViewIt() {
        let chat = lineage([
            "kind": "chat", "projectId": "chat-1", "sessionId": "s-1", "ref": "artifacts/pitch/index.html",
            "title": "Pitch Q4",
        ])
        let newer = ArtifactProvenance.make(chat, facts: facts(["sourceNewer": ["modifiedAt": 9]]), world: world)
        XCTAssertEqual(newer.text, "Newer version in “Pitch Q4” · View")
        XCTAssertEqual(newer.state, .newer)
        XCTAssertEqual(newer.route, .chat(projectId: "chat-1", sessionId: "s-1", page: "artifacts/pitch/index.html"))
        XCTAssertEqual(
            ArtifactProvenance.make(
                lineage(["kind": "library"]), facts: facts(["sourceNewer": ["modifiedAt": 9]]), world: world
            ).text,
            "Newer version in the library · View")
        XCTAssertEqual(
            ArtifactProvenance.make(
                lineage(["kind": "chat", "sessionId": "s-1"]), facts: facts(["sourceNewer": ["modifiedAt": 9]]),
                world: world
            ).text,
            "Newer version available · View")
    }

    func testWordsAGoneSourceAsUnavailableWhateverElseItSays() {
        let chip = ArtifactProvenance.make(
            lineage(["kind": "chat", "projectId": "chat-1", "sessionId": "s-1", "title": "Pitch Q4"]),
            facts: facts(["sourceGone": true, "sourceNewer": ["modifiedAt": 9]]), world: world)
        XCTAssertEqual(chip.text, "From your chat “Pitch Q4” (no longer available)")
        XCTAssertEqual(chip.state, .gone)
        XCTAssertNil(chip.route)
    }

    func testGivesASourcePageAQuietChipToItsNewestChangedCopy() {
        func copy(_ kind: String, _ projectId: String, _ modifiedAt: Int) -> [String: Any] {
            ["target": ["kind": kind, "ref": "x", "projectId": projectId, "path": "/work/mokun-web"], "modifiedAt": modifiedAt]
        }
        let design = ArtifactProvenance.chip(
            lineage: nil,
            facts: facts(["copiesNewer": [copy("library", "", 1), copy("design", "design-1", 5)]]), world: world)
        XCTAssertEqual(design?.text, "Changed in Design · View")
        XCTAssertEqual(design?.route, .design(projectId: "design-1"))
        XCTAssertEqual(design?.state, .changed)
        XCTAssertEqual(
            ArtifactProvenance.chip(lineage: nil, facts: facts(["copiesNewer": [copy("code", "", 1)]]), world: world)?.text,
            "Changed in your app · View")
        XCTAssertEqual(
            ArtifactProvenance.chip(lineage: nil, facts: facts(["copiesNewer": [copy("library", "", 1)]]), world: world)?.text,
            "Changed in the library · View")
    }

    func testShowsNothingForAPageWithNoLinkOrAChangedCopyThisWindowCannotOpen() {
        XCTAssertNil(ArtifactProvenance.chip(lineage: nil, facts: nil, world: world))
        let unreachable: [String: Any] = [
            "target": ["kind": "design", "ref": "x", "projectId": "design-9"], "modifiedAt": 1,
        ]
        XCTAssertNil(ArtifactProvenance.chip(lineage: nil, facts: facts(["copiesNewer": [unreachable]]), world: world))
    }

    func testNeverWordsASourceWithTeamWords() {
        for source: [String: Any] in [
            ["kind": "chat", "title": "A"], ["kind": "design", "title": "B"], ["kind": "workspace", "path": "/w/c"],
            ["kind": "library"],
        ] {
            let text = ArtifactProvenance.make(lineage(source), world: world).text.lowercased()
            for word in ["lineage", "provenance", "source"] { XCTAssertFalse(text.contains(word), text) }
        }
    }
}
