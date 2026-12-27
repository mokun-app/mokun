import MokunGUIKit
import XCTest
@testable import Mokun

/// Which tree rows show the "Mokun is on this file" dot: the running turn's
/// steps, mapped from the runtime's absolute `resolvedPath` into the folder.
final class ExplorerLiveTargetsTests: XCTestCase {
    private let root = "/Users/test/Project"

    /// A step as the runtime sends it (invented content).
    private func step(
        _ id: String,
        phase: PresentationPhase = .running,
        access: String? = nil,
        resolvedPath: String? = nil
    ) throws -> TurnStepSnapshot {
        var json: [String: Any] = [
            "id": id, "kind": "tool", "phase": phase.rawValue, "title": "Step", "summary": "",
            "icon": PresentationIcon.read.rawValue
        ]
        if let resolvedPath { json["resolvedPath"] = resolvedPath }
        if let access { json["resolvedAccess"] = access }
        return try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: json))
    }

    func testStepWireDecodesResolvedPathAndToleratesItsAbsence() throws {
        XCTAssertEqual(try step("a", resolvedPath: root + "/a.md").resolvedPath, root + "/a.md")
        XCTAssertNil(try step("b").resolvedPath)
    }

    func testOnlyRunningStepsMarkAFile() throws {
        let targets = ExplorerLiveTargets.derive(steps: [
            try step("done", phase: .completed, resolvedPath: root + "/old.md"),
            try step("wait", phase: .pending, resolvedPath: root + "/queued.md"),
            try step("live", resolvedPath: root + "/live.md"),
            try step("none")
        ], root: root)
        XCTAssertEqual(targets.files, ["live.md": .reading])
    }

    func testOnlyFilesInsideTheFolderCount() throws {
        let targets = ExplorerLiveTargets.derive(steps: [
            try step("out", resolvedPath: "/Users/test/Elsewhere/x.md"),
            try step("sibling", resolvedPath: "/Users/test/Project-copy/x.md"),
            try step("root", resolvedPath: root),
            try step("in", resolvedPath: root + "/Nordlicht GmbH/Angebot.docx")
        ], root: root)
        XCTAssertEqual(Set(targets.files.keys), ["Nordlicht GmbH/Angebot.docx"])
    }

    func testReadingAndWritingFollowTheRuntimeAccess() throws {
        let targets = ExplorerLiveTargets.derive(steps: [
            try step("r", access: "read", resolvedPath: root + "/r.md"),
            try step("w", access: "write", resolvedPath: root + "/w.md"),
            try step("d", access: "write", resolvedPath: root + "/d.docx"),
            try step("u", resolvedPath: root + "/u.md"),
            try step("x", access: "rename", resolvedPath: root + "/x.md")
        ], root: root)
        XCTAssertEqual(targets.files, ["r.md": .reading, "w.md": .writing, "d.docx": .writing, "u.md": .reading, "x.md": .reading])
    }

    func testWritingWinsWhenTwoStepsTouchOneFile() throws {
        let targets = ExplorerLiveTargets.derive(steps: [
            try step("w", access: "write", resolvedPath: root + "/a.md"),
            try step("r", access: "read", resolvedPath: root + "/a.md")
        ], root: root)
        XCTAssertEqual(targets.files, ["a.md": .writing])
    }

    func testFoldersAroundAFileGetTheQuietRollUp() throws {
        let targets = ExplorerLiveTargets.derive(
            steps: [try step("w", access: "write", resolvedPath: root + "/docs/api/spec.md")],
            root: root
        )
        XCTAssertEqual(targets.mark(for: "docs/api/spec.md"), .target(.writing))
        XCTAssertEqual(targets.mark(for: "docs/api"), .inside)
        XCTAssertEqual(targets.mark(for: "docs"), .inside)
        XCTAssertNil(targets.mark(for: "docs/other.md"))
        XCTAssertNil(targets.mark(for: "src"))
    }

    func testNoRunningTargetIsTheEmptyValue() throws {
        let targets = ExplorerLiveTargets.derive(steps: [try step("done", phase: .completed)], root: root)
        XCTAssertEqual(targets, .none)
    }

    func testTooltipsNameTheAccess() {
        XCTAssertEqual(ExplorerLiveMark.target(.reading).help, "Mokun is reading this file")
        XCTAssertEqual(ExplorerLiveMark.target(.writing).help, "Mokun is writing this file")
    }
}
