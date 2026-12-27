import AppKit
import SwiftUI
import MokunGUIKit
import XCTest
@testable import Mokun

/// The browser step card on the rail: what the wire decodes to, which steps it hides, what its
/// line says and which tab "show in the pane" picks.
final class BrowserStepCardTests: XCTestCase {
    private func stepJSON(id: String, phase: String = "completed", browser: String) -> String {
        """
        {"id":"\(id)","kind":"tool","phase":"\(phase)","title":"Browser","summary":"","icon":"browser",
         "toolName":"browser","startedAt":1,"browser":\(browser)}
        """
    }

    private func decode(_ json: String) throws -> TurnStepSnapshot {
        try JSONDecoder().decode(TurnStepSnapshot.self, from: Data(json.utf8))
    }

    private let cardJSON = """
    {"url":"http://localhost:5173/login","tabId":"tab-2","image":"/ws/shot.png","label":{"key":"browser.click"},
     "card":{"stepIds":["a","b","c"],"phase":"running","count":3,"host":"localhost:5173",
             "title":"Browser · localhost:5173 · 3 steps","titlePhrase":[{"key":"browser"}],
             "steps":[{"stepId":"a","label":"Opens /login","labelPhrase":{"key":"x"},"phase":"completed"},
                      {"stepId":"b","label":"types email","labelPhrase":{"key":"x"},"phase":"completed"},
                      {"stepId":"c","label":"clicks Sign in","labelPhrase":{"key":"x"},"phase":"running"}],
             "show":{"url":"http://localhost:5173/login","tabId":"tab-2"},"image":"/ws/shot.png"}}
    """

    func testACardDecodesFromTheRailStep() throws {
        let step = try decode(stepJSON(id: "a", browser: cardJSON))
        let card = try XCTUnwrap(step.browser?.card)
        XCTAssertEqual(card.count, 3)
        XCTAssertEqual(card.title, "Browser · localhost:5173 · 3 steps")
        XCTAssertEqual(card.steps.map(\.label), ["Opens /login", "types email", "clicks Sign in"])
        XCTAssertEqual(card.show, BrowserStepCard.Target(url: "http://localhost:5173/login", tabId: "tab-2"))
        XCTAssertEqual(card.image, "/ws/shot.png")
        XCTAssertTrue(card.isRunning)
        XCTAssertTrue(card.drawsAsCard)
    }

    func testAFoldedStepAndAStepWithoutBrowserFactsDecode() throws {
        let folded = try decode(stepJSON(id: "b", browser: #"{"foldedInto":"a","url":"http://localhost:5173/"}"#))
        XCTAssertEqual(folded.browser?.foldedInto, "a")
        XCTAssertNil(folded.browser?.card)
        let plain = try decode("""
        {"id":"p","kind":"tool","phase":"completed","title":"Read","summary":"","icon":"read","startedAt":1}
        """)
        XCTAssertNil(plain.browser)
    }

    func testACardMissingFieldsStillDecodesInsteadOfLosingTheStep() throws {
        let step = try decode(stepJSON(id: "a", browser: #"{"card":{"count":2,"title":"Browser"}}"#))
        let card = try XCTUnwrap(step.browser?.card)
        XCTAssertEqual(card.count, 2)
        XCTAssertFalse(card.drawsAsCard)
    }

    func testAStretchOfOneCallStaysTheOrdinaryRow() {
        let card = BrowserStepCard(
            phase: .completed, count: 1, title: "Browser",
            steps: [.init(stepId: "a", label: "Opens /", phase: .completed)])
        XCTAssertFalse(card.drawsAsCard)
    }

    func testFoldedStepsLeaveTheFlatListWhenTheirCardIsThere() throws {
        let carrier = try decode(stepJSON(id: "a", browser: cardJSON))
        let folded = try decode(stepJSON(id: "b", browser: #"{"foldedInto":"a"}"#))
        let other = try decode("""
        {"id":"r","kind":"tool","phase":"completed","title":"Read","summary":"","icon":"read","startedAt":1}
        """)
        XCTAssertEqual(BrowserStepFold.hidingFolded([carrier, folded, other]).map(\.id), ["a", "r"])
    }

    func testAFoldedStepWithoutItsCardStaysVisible() throws {
        let orphan = try decode(stepJSON(id: "b", browser: #"{"foldedInto":"gone"}"#))
        XCTAssertEqual(BrowserStepFold.hidingFolded([orphan]).map(\.id), ["b"])
    }

    // MARK: What the card says

    private func card(_ phase: PresentationPhase, host: String? = "localhost:5173", url: String = "http://localhost:5173/login", labels: [String] = ["opens /login", "types email", "clicks Sign in"]) -> BrowserStepCard {
        BrowserStepCard(
            phase: phase, count: labels.count, title: "t", host: host,
            steps: labels.enumerated().map { .init(stepId: "s\($0.offset)", label: $0.element, phase: $0.offset == labels.count - 1 ? phase : .completed) },
            show: .init(url: url, tabId: "tab-2"))
    }

    func testTheTitleIsThePageTitleOfTheOpenTabElseTheHost() {
        let tabs = [BrowserPaneTab(id: "tab-2", title: "Sign in · Garden", url: "http://localhost:5173/login", active: true)]
        XCTAssertEqual(BrowserCardPresentation.title(card(.completed), tabs: tabs), "Sign in · Garden")
        XCTAssertEqual(BrowserCardPresentation.title(card(.completed), tabs: []), "localhost:5173")
        let untitled = [BrowserPaneTab(id: "tab-2", title: "", url: "http://localhost:5173/login", active: true)]
        XCTAssertEqual(BrowserCardPresentation.title(card(.completed), tabs: untitled), "localhost:5173")
    }

    func testTheAddressNeverRepeatsTheHostTheTitleHolds() {
        XCTAssertEqual(BrowserCardPresentation.address(card(.completed), title: "Sign in · Garden"), "localhost:5173/login")
        XCTAssertEqual(BrowserCardPresentation.address(card(.completed), title: "localhost:5173"), "/login")
        let root = card(.completed, url: "http://localhost:5173/")
        XCTAssertNil(BrowserCardPresentation.address(root, title: "localhost:5173"))
        XCTAssertEqual(BrowserCardPresentation.address(root, title: "Home"), "localhost:5173")
    }

    @MainActor
    func testACardOfTheUsersOwnBrowserNamesItAndLeadsNowhereInThePane() throws {
        let step = try decode(stepJSON(id: "a", browser: """
        {"engine":"chrome","browserName":"Microsoft Edge",
         "card":{"stepIds":["a","b"],"phase":"completed","count":2,"host":"garden.example",
                 "title":"Microsoft Edge · garden.example · 2 steps","ownBrowser":"Microsoft Edge",
                 "steps":[{"stepId":"a","label":"looking at open tabs","phase":"completed"},
                          {"stepId":"b","label":"reading the page","phase":"completed"}]}}
        """))
        var own = try XCTUnwrap(step.browser?.card)
        XCTAssertEqual(own.ownBrowser, "Microsoft Edge")
        XCTAssertTrue(own.drawsAsCard)
        XCTAssertFalse(own.showsWindow)
        XCTAssertFalse(BrowserFlowSaveModel.canOffer(own))
        XCTAssertEqual(BrowserCardPresentation.heading(own, tabs: []), "garden.example")
        // With a screenshot the address strip says the host, so the line under it does not.
        own.image = "/ws/beds.png"
        XCTAssertTrue(own.showsWindow)
        XCTAssertNil(BrowserCardPresentation.heading(own, tabs: []))
    }

    func testTheHeadingIsOnlyWhatHeaderAndAddressDoNotSay() {
        let tabs = [BrowserPaneTab(id: "tab-2", title: "Sign in · Garden", url: "http://localhost:5173/login", active: true)]
        XCTAssertEqual(BrowserCardPresentation.heading(card(.completed), tabs: tabs), "Sign in · Garden")
        XCTAssertNil(BrowserCardPresentation.heading(card(.completed), tabs: []))
        let blank = BrowserStepCard(phase: .completed, count: 2, title: "Browser · 2 steps")
        XCTAssertNil(BrowserCardPresentation.heading(blank, tabs: []))
    }

    func testARunningCardNamesOnlyTheCurrentStepAndAFinishedOneNone() {
        XCTAssertEqual(BrowserCardPresentation.outcome(card(.running)), .running(step: "Clicks Sign in"))
        XCTAssertEqual(BrowserCardPresentation.outcome(card(.completed)), .finished)
        XCTAssertEqual(BrowserCardPresentation.outcome(card(.failed)), .failed)
        XCTAssertEqual(BrowserCardPresentation.outcome(card(.cancelled)), .ended)
    }

    func testOnlyTheOlderStepsFoldBehindTheToggle() {
        XCTAssertEqual(BrowserStepList.hiddenCount(2, expanded: false), 0)
        XCTAssertEqual(BrowserStepList.hiddenCount(5, expanded: false), 2)
        XCTAssertEqual(BrowserStepList.hiddenCount(5, expanded: true), 0)
    }

    // MARK: Show in the pane

    private func tab(_ id: String, _ url: String, active: Bool = false) -> BrowserPaneTab {
        BrowserPaneTab(id: id, title: "", url: url, active: active)
    }

    func testTheTabOfTheCardIsSelectedWhenItIsStillOpen() {
        let target = BrowserStepCard.Target(url: "http://localhost:5173/login", tabId: "tab-2")
        let tabs = [tab("tab-1", "http://localhost:5173/login", active: true), tab("tab-2", "http://localhost:5173/other")]
        XCTAssertEqual(BrowserShowTarget.resolve(target, tabs: tabs), .selectTab("tab-2"))
    }

    func testAClosedTabFallsBackToTheTabOnTheSamePageIgnoringTheQuery() {
        let target = BrowserStepCard.Target(url: "http://localhost:5173/login?token=REDACTED", tabId: "gone")
        let tabs = [tab("a", "http://localhost:5173/home"), tab("b", "http://127.0.0.1:5173/login/?token=abc")]
        XCTAssertEqual(BrowserShowTarget.resolve(target, tabs: tabs), .selectTab("b"))
    }

    func testWithoutAMatchingTabThePaneIsOnlyRevealed() {
        let target = BrowserStepCard.Target(url: "http://localhost:5173/login")
        XCTAssertEqual(BrowserShowTarget.resolve(target, tabs: [tab("a", "http://localhost:5174/login")]), .reveal)
        XCTAssertEqual(BrowserShowTarget.resolve(target, tabs: []), .reveal)
        XCTAssertEqual(BrowserShowTarget.resolve(.init(url: "not a url"), tabs: [tab("a", "about:blank")]), .reveal)
    }
}

/// Opt-in renders of the browser card in the chat rail, light + dark, offscreen. Skipped unless the runner gets
/// `MOKUN_VISUAL_SNAPSHOT_DIR`. The page picture is drawn here; every name and address is invented.
@MainActor
final class BrowserStepCardSnapshotTests: XCTestCase {
    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    /// An invented page: a nav bar, a hero with a heading and a row of tiles, 1280 x 800.
    private func writePage(to dir: URL) throws -> String {
        let size = NSSize(width: 1280, height: 800)
        let image = NSImage(size: size)
        image.lockFocus()
        NSColor(calibratedRed: 0.96, green: 0.97, blue: 0.94, alpha: 1).setFill()
        NSRect(origin: .zero, size: size).fill()
        NSColor(calibratedRed: 0.2, green: 0.42, blue: 0.3, alpha: 1).setFill()
        NSRect(x: 0, y: 700, width: 1280, height: 100).fill()
        NSColor(calibratedRed: 0.3, green: 0.55, blue: 0.38, alpha: 1).setFill()
        NSRect(x: 0, y: 330, width: 1280, height: 370).fill()
        let heading: [NSAttributedString.Key: Any] = [.font: NSFont.boldSystemFont(ofSize: 76), .foregroundColor: NSColor.white]
        "Garden Fair 2027".draw(at: NSPoint(x: 80, y: 520), withAttributes: heading)
        let body: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 30), .foregroundColor: NSColor.white]
        "Seeds, tools and talks for the allotment".draw(at: NSPoint(x: 84, y: 450), withAttributes: body)
        NSColor(calibratedRed: 0.86, green: 0.6, blue: 0.3, alpha: 1).setFill()
        for column in 0..<4 {
            NSBezierPath(roundedRect: NSRect(x: 80 + column * 290, y: 70, width: 260, height: 220), xRadius: 18, yRadius: 18).fill()
        }
        image.unlockFocus()
        let tiff = try XCTUnwrap(image.tiffRepresentation)
        let png = try XCTUnwrap(NSBitmapImageRep(data: tiff)?.representation(using: .png, properties: [:]))
        let url = dir.appendingPathComponent("page.png")
        try png.write(to: url)
        return url.path
    }

    private func steps(_ labels: [String], running: Bool) -> [BrowserStepCard.Step] {
        labels.enumerated().map { index, label in
            .init(stepId: "s\(index)", label: label, phase: running && index == labels.count - 1 ? .running : .completed)
        }
    }

    private let labels = [
        "opening garden.test:8099/fair", "opening garden.test:8099/fair/talks", "running a check on the page",
        "taking a screenshot", "clicking “Tickets”"
    ]

    private func card(phase: PresentationPhase, image: String?, count: Int = 5, host: String? = "garden.test:8099") -> BrowserStepCard {
        let used = Array(labels.prefix(count))
        var steps = steps(used, running: phase == .running)
        if phase == .failed, !steps.isEmpty { steps[steps.count - 1] = .init(stepId: "s\(count - 1)", label: used[count - 1], phase: .failed) }
        return BrowserStepCard(
            phase: phase, count: count, title: "Browser · \(host ?? "") · \(count) steps", host: host, steps: steps,
            show: .init(url: "http://garden.test:8099/fair"), image: image)
    }

    private func ownBrowserCard(phase: PresentationPhase, host: String?, name: String, image: String? = nil) -> BrowserStepCard {
        BrowserStepCard(
            phase: phase, count: 2, title: name, host: host,
            steps: steps(["looking at open tabs", "reading the page"], running: phase == .running),
            ownBrowser: name, image: image)
    }

    /// The pane's open tab on the card's page, with a title the card can show.
    private func seedTab(title: String?) throws {
        var state = try JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any] ?? [:]
        state["browserPane"] = [
            "url": "http://garden.test:8099/fair", "title": title ?? "", "loading": false, "canGoBack": false,
            "canGoForward": false, "viewport": ["width": 1280, "height": 800],
            "tabs": [["id": "tab-1", "title": title ?? "", "url": "http://garden.test:8099/fair", "active": true]]
        ]
        MokunAPIService.shared.currentState = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: state))
    }

    private func write<Content: View>(_ content: Content, name: String, width: CGFloat, to dir: URL) async throws {
        for scheme in [ColorScheme.light, .dark] {
            let page = content
                .padding(24)
                .frame(width: width + 48, alignment: .topLeading)
                .fixedSize(horizontal: false, vertical: true)
                .background(MokunTheme.windowBackground)
                .environment(MokunAPIService.shared)
                .environment(MokunAppState())
                .environment(BrowserPaneStore())
                .environment(\.colorScheme, scheme)
            let host = NSHostingView(rootView: AnyView(page))
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            let fitting = host.fittingSize
            host.frame = NSRect(origin: .zero, size: NSSize(width: width + 48, height: max(fitting.height, 60)))
            let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            try await Task.sleep(for: .milliseconds(700))
            host.layoutSubtreeIfNeeded()
            host.display()
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            try png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    func testRenderBrowserCardStates() async throws {
        let dir = try outputDirectory()
        BrowserPaneChatRouter.show = { _ in }
        defer { BrowserPaneChatRouter.show = nil }
        let scratch = FileManager.default.temporaryDirectory.appendingPathComponent("browser-card-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: scratch, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: scratch) }
        let page = try writePage(to: scratch)
        let prefix = ProcessInfo.processInfo.environment["MOKUN_CARD_RENDER_PREFIX"] ?? "browser-card"
        defer { MokunAPIService.shared.currentState = nil }
        try seedTab(title: "Garden Fair 2027 · Tickets and talks")
        try await write(BrowserStepCardView(card: card(phase: .running, image: page)), name: "\(prefix)-1-running", width: 680, to: dir)
        try await write(BrowserStepCardView(card: card(phase: .running, image: nil, count: 2)), name: "\(prefix)-1b-running-no-image", width: 680, to: dir)
        try seedTab(title: "Garden Fair 2027 · Tickets and talks")
        try await write(BrowserStepCardView(card: card(phase: .completed, image: page)), name: "\(prefix)-2-finished", width: 680, to: dir)
        try await write(BrowserStepCardView(card: card(phase: .failed, image: page, count: 4)), name: "\(prefix)-3-failed", width: 680, to: dir)
        try await write(BrowserStepCardView(card: card(phase: .cancelled, image: page, count: 3)), name: "\(prefix)-3b-ended", width: 680, to: dir)
        try seedTab(title: nil)
        try await write(BrowserStepCardView(card: card(phase: .completed, image: nil)), name: "\(prefix)-4-no-image", width: 680, to: dir)
        try seedTab(title: "Garden Fair 2027")
        try await write(BrowserStepCardView(card: card(phase: .completed, image: page)), name: "\(prefix)-6-narrow", width: 340, to: dir)
        let two = VStack(alignment: .leading, spacing: 10) {
            BrowserStepCardView(card: card(phase: .completed, image: page, count: 3))
            BrowserStepCardView(card: card(phase: .running, image: page, host: "docs.garden.test"))
        }
        try await write(two, name: "\(prefix)-5-two-groups", width: 680, to: dir)
        try await write(BrowserStepCardView(card: card(phase: .completed, image: page), startsExpanded: true), name: "\(prefix)-7-expanded", width: 680, to: dir)
        let own = VStack(alignment: .leading, spacing: 16) {
            BrowserStepCardView(card: ownBrowserCard(phase: .completed, host: nil, name: "Google Chrome"))
            BrowserStepCardView(card: ownBrowserCard(phase: .running, host: "garden.test", name: "Microsoft Edge"))
            BrowserStepCardView(card: ownBrowserCard(phase: .completed, host: "garden.test", name: "Microsoft Edge", image: page))
        }
        try await write(own, name: "\(prefix)-8-own-browser", width: 680, to: dir)
    }
}
