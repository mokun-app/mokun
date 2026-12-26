import XCTest
@testable import Mokun

final class RuntimeStartupWarmTests: XCTestCase {
    private let root = URL(fileURLWithPath: "/Applications/Mokun.app/Contents/Resources/runtime", isDirectory: true)

    func testListsTheRecordedFilesUnderTheRuntimeRoot() {
        let files = RuntimeStartupWarm.startupFiles(
            root: root,
            list: "host-dist/bin.js\nnode_modules/garden-kit/index.js\n\n"
        )
        XCTAssertEqual(files.map(\.path), [
            root.appendingPathComponent("host-dist/bin.js").path,
            root.appendingPathComponent("node_modules/garden-kit/index.js").path
        ])
    }

    func testSkipsLinesThatLeaveTheRoot() {
        let files = RuntimeStartupWarm.startupFiles(
            root: root,
            list: "../outside.js\n/etc/hosts\nhost-dist/../../escape.js\nhost-dist//bin.js\n"
        )
        XCTAssertEqual(files, [])
    }
}
