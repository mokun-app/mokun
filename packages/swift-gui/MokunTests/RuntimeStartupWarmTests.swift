import XCTest
@testable import Mokun

final class RuntimeStartupWarmTests: XCTestCase {
    private let root = URL(fileURLWithPath: "/Applications/Mokun.app/Contents/Resources/runtime", isDirectory: true)

    func testListsTheRecordedFilesUnderTheRuntimeRoot() {
        let files = RuntimeStartupWarm.startupFiles(
            root: root,
            list: "cli-dist/bin.js\nnode_modules/garden-kit/index.js\n\n"
        )
        XCTAssertEqual(files.map(\.path), [
            root.appendingPathComponent("cli-dist/bin.js").path,
            root.appendingPathComponent("node_modules/garden-kit/index.js").path
        ])
    }

    func testSkipsLinesThatLeaveTheRoot() {
        let files = RuntimeStartupWarm.startupFiles(
            root: root,
            list: "../outside.js\n/etc/hosts\ncli-dist/../../escape.js\ncli-dist//bin.js\n"
        )
        XCTAssertEqual(files, [])
    }
}
