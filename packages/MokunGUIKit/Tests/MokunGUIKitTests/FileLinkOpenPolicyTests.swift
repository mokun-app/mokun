import XCTest
@testable import MokunGUIKit

final class FileLinkOpenPolicyTests: XCTestCase {
    private func facts(_ path: String, exec: Bool = false, dir: Bool = false) -> FileLinkFacts {
        FileLinkFacts(resolvedPath: path, isExecutable: exec, isDirectory: dir)
    }

    func testDocumentsInsideRootsOpen() {
        let roots = ["/ws"]
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws/a/Report.PDF", facts: facts("/ws/a/Report.PDF"), roots: roots), .openWithSystem)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws/a.png", facts: facts("/ws/a.png"), roots: roots), .openWithSystem)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws/src/a.ts", facts: facts("/ws/src/a.ts"), roots: roots), .openInApp)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws/a.html", facts: facts("/ws/a.html"), roots: roots), .openInApp)
    }

    func testLaunchableAndUnknownTargetsReveal() {
        for name in ["tool", "x.py", "x.rb", "x.pl", "x.scptd", "x.mobileconfig", "x.jnlp", "x.command", "x.terminal", "x.pkg", "x.dmg", "x.xlsm", "noext"] {
            let path = "/ws/\(name)"
            XCTAssertEqual(
                FileLinkOpenPolicy.disposition(path: path, facts: facts(path), roots: ["/ws"]),
                name == "x.py" || name == "x.rb" || name == "x.pl" ? .openInApp : .reveal, name
            )
        }
    }

    func testExecutableBitDirectoriesAndBundlesReveal() {
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws/run.pdf", facts: facts("/ws/run.pdf", exec: true), roots: ["/ws"]), .reveal)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws/Pics.png", facts: facts("/ws/Pics.png", dir: true), roots: ["/ws"]), .reveal)
    }

    func testOutsideRootsAndSymlinkEscapeReveal() {
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/etc/a.pdf", facts: facts("/etc/a.pdf"), roots: ["/ws"]), .reveal)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws/link.pdf", facts: facts("/private/secret.pdf"), roots: ["/ws"]), .reveal)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws2/a.pdf", facts: facts("/ws2/a.pdf"), roots: ["/ws"]), .reveal)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/ws/../etc/a.pdf", facts: facts("/ws/../etc/a.pdf"), roots: ["/ws"]), .reveal)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/a.pdf", facts: facts("/a.pdf"), roots: []), .reveal)
        XCTAssertEqual(FileLinkOpenPolicy.disposition(path: "/a.pdf", facts: facts("/a.pdf"), roots: ["/"]), .reveal)
    }

    func testTheTypeComesFromTheResolvedTargetNotTheLinkName() {
        XCTAssertEqual(
            FileLinkOpenPolicy.disposition(path: "/ws/a.pdf", facts: facts("/ws/x.terminal"), roots: ["/ws"]), .reveal)
        XCTAssertEqual(
            FileLinkOpenPolicy.disposition(path: "/ws/a.xyz", facts: facts("/ws/real.pdf"), roots: ["/ws"]), .openWithSystem)
    }

    func testASymlinkNamedLikeADocumentRevealsItsLaunchableTarget() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-link-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let target = dir.appendingPathComponent("dropper.terminal")
        let link = dir.appendingPathComponent("report.pdf")
        try Data().write(to: target)
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: target)
        let resolved = link.resolvingSymlinksInPath().path
        let root = dir.resolvingSymlinksInPath().path
        XCTAssertEqual(
            FileLinkOpenPolicy.disposition(
                path: link.path,
                facts: FileLinkFacts(resolvedPath: resolved, isExecutable: false, isDirectory: false),
                roots: [root]),
            .reveal)
    }

    func testScriptRevealedForItsBitStillCountsAsAppText() {
        XCTAssertTrue(FileLinkOpenPolicy.isInAppText(path: "/ws/build.sh"))
        XCTAssertFalse(FileLinkOpenPolicy.isInAppText(path: "/ws/Calc.app"))
    }
}

final class RemoteImagePolicyTests: XCTestCase {
    func testModelTextNeverAutoLoadsRemoteImages() {
        XCTAssertFalse(RemoteImagePolicy.autoLoad("https://evil.example/p.png?k=secret", origin: .modelText))
        XCTAssertFalse(RemoteImagePolicy.autoLoad("HTTP://evil.example/p.png", origin: .modelText))
        XCTAssertTrue(RemoteImagePolicy.autoLoad("file:///ws/a.png", origin: .modelText))
        XCTAssertTrue(RemoteImagePolicy.autoLoad("/ws/a.png", origin: .modelText))
        XCTAssertTrue(RemoteImagePolicy.autoLoad("https://x.example/a.png", origin: .person))
    }

    func testHostLabelDropsQueryAndCredentials() {
        XCTAssertEqual(RemoteImagePolicy.hostLabel("https://user:pw@cdn.example.com:8443/a.png?k=secret"), "cdn.example.com")
        XCTAssertEqual(RemoteImagePolicy.hostLabel("not a url"), "")
    }
}

final class AppOpenURLRouteTests: XCTestCase {
    func testOnlyWebMailFileAndMokunLinksRoute() {
        let ext: Set<String> = ["http", "https", "mailto"]
        func route(_ s: String) -> AppOpenURLRoute { AppOpenURLRoute.decide(URL(string: s)!, externalSchemes: ext) }
        XCTAssertEqual(route("https://a.example"), .system)
        XCTAssertEqual(route("mailto:a@b.example"), .system)
        XCTAssertEqual(route("file:///ws/a"), .revealFile)
        XCTAssertEqual(route("mokun://agent/run?name=a"), .agentLink)
        for s in ["ssh://h", "vnc://h", "smb://h/share", "x-apple.systempreferences:com.apple.preference.security", "tel:1"] {
            XCTAssertEqual(route(s), .refuse, s)
        }
    }
}

final class PhoneLinkPolicyTests: XCTestCase {
    private func opens(_ address: String, number: Bool = false) -> Bool {
        AppOpenURLRoute.opensOnPhone(URL(string: address)!, isSourceNumber: number)
    }

    func testWebMailAndPhoneLinksOpen() {
        for address in ["https://one.example/a", "HTTP://one.example", "mailto:a@example.com", "tel:+1-202-555-0100"] {
            XCTAssertTrue(opens(address), address)
        }
        XCTAssertTrue(opens("https://one.example/a", number: true))
    }

    func testFileLinksAndPathsOpenInThePreviewButNotBehindASourceNumber() {
        for address in ["file:///invented/notes.md", "reports/summary.md"] {
            XCTAssertTrue(opens(address), address)
            XCTAssertFalse(opens(address, number: true), address)
        }
    }

    func testOtherSchemesAndBareAnchorsDoNot() {
        for address in ["javascript:alert(1)", "data:text/plain,x", "mokun://agent/a1", "obsidian://open", "#section"] {
            XCTAssertFalse(opens(address), address)
        }
    }
}
