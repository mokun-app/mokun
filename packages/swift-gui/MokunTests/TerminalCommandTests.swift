import XCTest
@testable import Mokun

@MainActor
final class StubTerminalCommand: TerminalCommandService {
    var status: TerminalCommandStatus
    var failure: TerminalCommandFailure?

    init(_ status: TerminalCommandStatus) { self.status = status }

    func link() throws(TerminalCommandFailure) {
        if let failure { throw failure }
        status = .on
    }

    func unlink() throws(TerminalCommandFailure) {
        if let failure { throw failure }
        status = .off
    }
}

@MainActor
final class TerminalCommandTests: XCTestCase {
    private static let app = "/Applications/Lindenhof.app/Contents/Resources"
    private let link = TerminalCommandLink(launcher: "\(app)/Resources/mokun")

    func testOnlyACopyThatStaysOffersItsStartScript() {
        let launcher = { TerminalCommandLink.launcher(resources: $0, isExecutable: { _ in true }) }
        XCTAssertEqual(launcher(Self.app), "\(Self.app)/Resources/mokun")
        XCTAssertNil(launcher("/Volumes/Lindenhof/Lindenhof.app/Contents/Resources"))
        XCTAssertNil(launcher("/private/var/folders/x/AppTranslocation/1F/d/Lindenhof.app/Contents/Resources"))
        XCTAssertNil(launcher("/Users/demo/Library/Developer/Xcode/DerivedData/L-1/Lindenhof.app/Contents/Resources"))
        XCTAssertNil(TerminalCommandLink.launcher(resources: Self.app, isExecutable: { _ in false }))
    }

    func testTheStatusTellsOurLinkFromAnotherProgramsFile() {
        XCTAssertEqual(link.status(target: nil, exists: false), .off)
        XCTAssertEqual(link.status(target: link.launcher, exists: true), .on)
        XCTAssertEqual(link.status(target: "/Users/demo/Old.app/Contents/Resources/Resources/mokun", exists: false), .off)
        XCTAssertEqual(link.status(target: "../Cellar/mokun/1.0/bin/mokun", exists: true), .taken)
        XCTAssertEqual(link.status(target: nil, exists: true), .taken)
        XCTAssertEqual(TerminalCommandLink(launcher: nil).status(target: nil, exists: false), .unavailable)
    }

    /// The shell lines as they run with the password, here on a folder of the test's own.
    func testTheShellLinesLinkAndUnlinkButKeepAForeignFile() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("Jo's \"bin\" \(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let command = root.appendingPathComponent("bin/mokun").path
        let link = TerminalCommandLink(command: command, launcher: "/Applications/Jo's.app/Contents/Resources/Resources/mokun")
        let run = { (shell: String) -> NSDictionary? in
            var details: NSDictionary?
            let source = TerminalCommandLink.appleScript(shell: shell, prompt: "")
                .replacingOccurrences(of: " with prompt \"\" with administrator privileges", with: "")
            _ = NSAppleScript(source: source)?.executeAndReturnError(&details)
            return details
        }
        XCTAssertNil(run(try XCTUnwrap(link.linkScript)))
        XCTAssertEqual(try FileManager.default.destinationOfSymbolicLink(atPath: command), link.launcher)
        XCTAssertNil(run(link.unlinkScript))
        XCTAssertThrowsError(try FileManager.default.destinationOfSymbolicLink(atPath: command))

        try "someone else's".write(toFile: command, atomically: true, encoding: .utf8)
        XCTAssertNotNil(run(try XCTUnwrap(link.linkScript)))
        XCTAssertNotNil(run(link.unlinkScript))
        XCTAssertEqual(try String(contentsOfFile: command, encoding: .utf8), "someone else's")
    }

    func testTheModelReadsTheStateBackAndKeepsTheReason() {
        let service = StubTerminalCommand(.off)
        let model = TerminalCommandModel(service: service)
        XCTAssertNil(model.note)
        service.failure = .cancelled
        model.setEnabled(true)
        XCTAssertEqual(model.status, .off)
        XCTAssertNotNil(model.note)
        service.failure = nil
        model.setEnabled(true)
        XCTAssertEqual(model.status, .on)
        XCTAssertNil(model.note)
        model.setEnabled(false)
        XCTAssertEqual(model.status, .off)
    }
}
