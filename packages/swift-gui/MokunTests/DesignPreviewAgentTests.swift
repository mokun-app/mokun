import MokunGUIKit
import CoreGraphics
import WebKit
import XCTest
@testable import Mokun

/// The native Design preview's page agent wire (`contracts/design-preview-agent.json`,
/// written by the runtime's `design-preview-agent/protocol.test.ts`), the
/// route the web view loads pages through, and the host's replay after loads.
@MainActor
final class DesignPreviewAgentTests: XCTestCase {
    func testAPickIsNamedByWhatItShowsNeverByItsTag() {
        XCTAssertEqual(DesignPreviewPick.displayName(of: ["tag": "span", "text": "  Welcome\n back "]), "Welcome back")
        XCTAssertEqual(DesignPreviewPick.displayName(of: ["tag": "button", "name": "Sign in", "text": "→"]), "Sign in", "the accessible name first")
        XCTAssertEqual(DesignPreviewPick.displayName(of: ["tag": "img", "text": "", "attributes": ["alt": "Team photo"]]), "Team photo")
        XCTAssertEqual(DesignPreviewPick.displayName(of: ["tag": "input", "attributes": ["placeholder": "Email"]]), "Email")
        XCTAssertEqual(DesignPreviewPick.displayName(of: ["tag": "img", "text": ""]), "Image")
        XCTAssertEqual(DesignPreviewPick.displayName(of: ["tag": "div", "text": ""]), "Element")
        XCTAssertEqual(DesignPreviewPick.displayName(of: ["tag": "div", "role": "button", "text": ""]), "Button", "the role wins over the tag")
        let long = DesignPreviewPick.displayName(of: ["tag": "p", "text": String(repeating: "é", count: 80)])
        XCTAssertEqual(long.count, DesignPreviewPick.nameMaxCharacters)
        XCTAssertTrue(long.hasSuffix("…"))
    }

    func testEveryAgentMessageOfTheFixtureDecodes() throws {
        let fixture = try DesignPreviewAgentFixture.load()
        XCTAssertEqual(fixture["channel"] as? String, designPreviewAgentChannel)
        XCTAssertEqual(try XCTUnwrap(fixture["draftMinIntervalMs"] as? Double), DesignDraftPreview.minReloadInterval * 1000, accuracy: 0.001)
        let messages = try XCTUnwrap(fixture["agentToHost"] as? [[String: Any]])
        let decoded = messages.map { DesignPreviewAgentMessage.decode($0) }
        XCTAssertFalse(decoded.contains(nil), "every kind the runtime sends decodes")

        guard case .ready(_, let title, let scroll, let viewport) = decoded[0] else { return XCTFail("ready") }
        XCTAssertEqual(title, "Landing")
        XCTAssertEqual(scroll, CGPoint(x: 0, y: 240))
        XCTAssertEqual(viewport, CGSize(width: 1280, height: 800))
        XCTAssertEqual(decoded[1], .scroll(CGPoint(x: 0, y: 512)))

        let edit = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        XCTAssertEqual(edit.selector, "#cta")
        XCTAssertEqual(edit.label, "Start free trial", "the element is named by what it shows, not by its tag")
        XCTAssertEqual(edit.text, "Start free trial")
        XCTAssertEqual(edit.style["padding"], "12px 24px")
        XCTAssertEqual(edit.element["role"] as? String, "button", "the element goes on untouched")
        XCTAssertEqual(edit.anchor?.viewportWidth, 1280)
        let comment = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "comment"))
        XCTAssertNil(comment.text)
        XCTAssertTrue(comment.style.isEmpty, "style comes only for edit")

        XCTAssertTrue(decoded.contains(.selectionRect(rect: nil, viewport: CGSize(width: 1280, height: 800))))
        XCTAssertTrue(decoded.contains(.escape))
        XCTAssertEqual(decoded.compactMap { if case .zoomKey(let key) = $0 { key } else { nil } }, ["in", "out", "reset", "fit"])
        let steps: [DesignHistoryStep] = decoded.compactMap { if case .historyKey(let step) = $0 { step } else { nil } }
        XCTAssertEqual(steps, [.undo, .redo])
        XCTAssertTrue(decoded.contains(.deck(index: 2, total: 12)), "a deck page reports its shown slide")
        XCTAssertTrue(
            decoded.contains(.motion(DesignMotionState(
                duration: 12,
                scenes: [DesignMotionScene(id: "hook", at: 0), DesignMotionScene(id: "reveal", at: 3.2), DesignMotionScene(id: "outro", at: 9.5)],
                time: 3.25, playing: false
            ))),
            "a motion page reports its film"
        )
        XCTAssertTrue(decoded.contains(.pickRefused(.shadow)), "an Edit pick the page cannot take is reported")
        XCTAssertTrue(decoded.contains(.textEdited(selector: "#cta", text: "Start now")), "typing in the page is reported")
    }

    func testTolerantDecoding() {
        XCTAssertEqual(DesignPreviewAgentMessage.decode(#"{"type":"scroll","x":1,"y":2}"#), .scroll(CGPoint(x: 1, y: 2)), "JSON text too")
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "zoomKey", "key": "wide"]))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "historyKey", "direction": "back"]))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "later"]))
        XCTAssertEqual(DesignPreviewAgentMessage.decode(["type": "pickRefused", "purpose": "edit", "reason": "frame"]), .pickRefused(.frame))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "pickRefused", "purpose": "edit", "reason": "later"]))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "pickRefused", "purpose": "comment", "reason": "shadow"]))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "picked", "selector": "#a"]), "no element, no pick")
        XCTAssertNil(DesignPreviewAgentMessage.decode(42))
    }

    func testHostMessagesMatchTheFixture() throws {
        let fixture = try DesignPreviewAgentFixture.load()
        let expected = try XCTUnwrap(fixture["hostToAgent"] as? [[String: Any]])
        let sent: [DesignPreviewHostMessage] = [
            .setMode(.reference), .setMode(.edit), .setMode(.edit, sticky: true), .setMode(.comment), .setMode(.none),
            .setMarkers([
                DesignPreviewMarker(n: 1, selector: "#cta", label: "Make the button bigger"),
                DesignPreviewMarker(n: 2, selector: "body > header > h1", label: nil)
            ]),
            .setSelection("#cta"), .setSelection(nil),
            .setPreviewStyles("#cta { font-size: 18px !important; }"), .setPreviewStyles(nil),
            .setPreviewAttributes(["data-hero": "centered", "data-motion": nil]), .setPreviewAttributes(nil),
            .scrollTo(CGPoint(x: 0, y: 240)),
            .deckGo(.next), .deckGo(.prev), .deckGo(.goto(4)),
            .motionGo(.seek(3.2)), .motionGo(.play), .motionGo(.pause),
            .setTextEditing(DesignTextEditing(selector: "#cta", text: "Start now")),
            .setTextEditing(DesignTextEditing(selector: "#line", runs: ["Explore"])), .setTextEditing(nil),
            .setDirectEdit(true), .setDirectEdit(false), .pointerLeft
        ]
        XCTAssertEqual(sent.count, expected.count)
        for (message, wire) in zip(sent, expected) {
            XCTAssertTrue(
                NSDictionary(dictionary: message.wireValue).isEqual(to: wire),
                "\(message) → \(message.wireValue) ≠ \(wire)"
            )
        }
    }

    func testTheOutlinesOfTheAlikeElementsMatchTheFixture() throws {
        let fixture = try DesignPreviewAgentFixture.load()
        let section = try XCTUnwrap(fixture["alsoChanged"] as? [String: Any])
        let wire = try XCTUnwrap(section["hostToAgent"] as? [String: Any])
        let message = DesignPreviewHostMessage.setAlsoChanged(["#plans > div:nth-of-type(2)"])
        XCTAssertTrue(NSDictionary(dictionary: message.wireValue).isEqual(to: wire))
    }

    func testFileRefNamesAWorkingFolderPageByItsPath() throws {
        let ref = DesignPreviewRoute.fileRef(path: "/Users/me/My Site/./index.html")
        XCTAssertEqual(ref, "@fs/Users/me/My Site/index.html")
        let page = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "s1", ref: ref))
        XCTAssertEqual(page.absoluteString, "mokun-design://preview/s1/@fs/Users/me/My%20Site/index.html?view=design")
        XCTAssertEqual(
            DesignPreviewRoute.runtimeURL(for: page, baseURL: "http://127.0.0.1:1")?.absoluteString,
            "http://127.0.0.1:1/api/artifacts/s1/@fs/Users/me/My%20Site/index.html?view=design"
        )
        let prefix = DesignPreviewRoute.folderPrefix(of: page)
        XCTAssertEqual(prefix, "/s1/@fs/Users/me/My Site/")
        let asset = try XCTUnwrap(URL(string: "app.js", relativeTo: page)?.absoluteURL)
        XCTAssertTrue(DesignPreviewRoute.isInside(asset, prefix: prefix))
        let parent = try XCTUnwrap(URL(string: "../secrets.txt", relativeTo: page)?.absoluteURL)
        XCTAssertFalse(DesignPreviewRoute.isInside(parent, prefix: prefix), "a page reaches only its own folder")
    }

    func testRouteLoadsThePageThroughTheRuntimeAndConfinesItsFolder() throws {
        let page = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "2026-10-10-landing", ref: "artifacts/new site/index.html"))
        XCTAssertEqual(page.absoluteString, "mokun-design://preview/2026-10-10-landing/artifacts/new%20site/index.html?view=design")
        let version = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "s1", ref: "artifacts/a/index.html", version: "run-7"))
        XCTAssertEqual(version.query, "view=design&version=run-7")
        XCTAssertNil(DesignPreviewRoute.pageURL(sessionId: "s1", ref: "artifacts/../x.html"))

        let remote = try XCTUnwrap(DesignPreviewRoute.runtimeURL(for: page, baseURL: "http://127.0.0.1:51234"))
        XCTAssertEqual(
            remote.absoluteString,
            "http://127.0.0.1:51234/api/artifacts/2026-10-10-landing/artifacts/new%20site/index.html?view=design"
        )

        let prefix = DesignPreviewRoute.folderPrefix(of: page)
        XCTAssertEqual(prefix, "/2026-10-10-landing/artifacts/new site/")
        let asset = try XCTUnwrap(URL(string: "design-system/tokens.css", relativeTo: page)?.absoluteURL)
        XCTAssertTrue(DesignPreviewRoute.isInside(asset, prefix: prefix), "the page's own assets load")
        XCTAssertEqual(
            DesignPreviewRoute.runtimeURL(for: asset, baseURL: "http://127.0.0.1:1")?.absoluteString,
            "http://127.0.0.1:1/api/artifacts/2026-10-10-landing/artifacts/new%20site/design-system/tokens.css?view=design"
        )
        let other = try XCTUnwrap(URL(string: "mokun-design://preview/other-chat/artifacts/x.html"))
        XCTAssertFalse(DesignPreviewRoute.isInside(other, prefix: prefix), "another chat's files never")
        let escaped = try XCTUnwrap(URL(string: "mokun-design://preview/2026-10-10-landing/artifacts/new%20site/%2E%2E/b.html"))
        XCTAssertFalse(DesignPreviewRoute.isInside(escaped, prefix: prefix), "no dot segments, encoded or not")
        XCTAssertFalse(DesignPreviewRoute.isInside(try XCTUnwrap(URL(string: "https://x.example/a")), prefix: prefix))
    }

    func testEveryRequestAsksForTheDesignViewAndOnlyTheOpenedPageKeepsItsVersion() throws {
        let opened = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "s1", ref: "artifacts/a/index.html", version: "run-7"))
        let base = "http://127.0.0.1:9"
        func remote(_ relative: String) throws -> String? {
            let url = try XCTUnwrap(URL(string: relative, relativeTo: opened)?.absoluteURL)
            return DesignPreviewRoute.runtimeURL(for: url, baseURL: base, openedPage: opened)?.absoluteString
        }
        XCTAssertEqual(
            DesignPreviewRoute.runtimeURL(for: opened, baseURL: base, openedPage: opened)?.absoluteString,
            "\(base)/api/artifacts/s1/artifacts/a/index.html?view=design&version=run-7"
        )
        XCTAssertEqual(try remote("about.html"), "\(base)/api/artifacts/s1/artifacts/a/about.html?view=design", "a link target gets the agent")
        XCTAssertEqual(
            try remote("about.html?version=run-7&tab=2"),
            "\(base)/api/artifacts/s1/artifacts/a/about.html?view=design",
            "a version never rides on a link target, and no page-supplied parameter reaches the runtime"
        )
        XCTAssertEqual(
            try remote("img/hero.png?export=pdf&duration=300&view=other&device=phone"),
            "\(base)/api/artifacts/s1/artifacts/a/img/hero.png?view=design",
            "a page's request cannot start an export"
        )
        XCTAssertEqual(try remote("index.html"), "\(base)/api/artifacts/s1/artifacts/a/index.html?view=design", "a link to the page itself shows the current file")
        XCTAssertEqual(try remote("img/hero.png"), "\(base)/api/artifacts/s1/artifacts/a/img/hero.png?view=design")
    }

    func testTheShownAddressMapsBackToItsPageRef() throws {
        let folder = "/s1/artifacts/new site/"
        let link = try XCTUnwrap(URL(string: "mokun-design://preview/s1/artifacts/new%20site/about.html"))
        XCTAssertEqual(
            DesignPreviewRoute.shownPage(of: link, sessionId: "s1", folder: folder),
            DesignPreviewShownPage(ref: "artifacts/new site/about.html", version: nil)
        )
        let version = try XCTUnwrap(URL(string: "mokun-design://preview/s1/artifacts/new%20site/index.html?view=design&version=run-7#top"))
        XCTAssertEqual(DesignPreviewRoute.shownPage(of: version, sessionId: "s1", folder: folder)?.version, "run-7")
        let outside = try XCTUnwrap(URL(string: "mokun-design://preview/s1/artifacts/other/x.html"))
        XCTAssertNil(DesignPreviewRoute.shownPage(of: outside, sessionId: "s1", folder: folder), "only the opened page's folder")
        XCTAssertNil(DesignPreviewRoute.shownPage(of: link, sessionId: "s2", folder: folder), "only the shown chat")
        XCTAssertNil(DesignPreviewRoute.shownPage(of: link, sessionId: "s1", folder: nil))
        XCTAssertTrue(DesignPreviewRoute.sameDocument(link.absoluteString + "?view=design#x", link))
        XCTAssertFalse(DesignPreviewRoute.sameDocument(link.absoluteString, outside), "a page cannot claim another address")
    }

    func testALinkToAVariantIsFollowedWithoutASecondLoad() throws {
        let host = DesignPreviewHost()
        var opened: [DesignPreviewShownPage] = []
        host.onNavigated = { opened.append($0) }
        let a = target("artifacts/a/a.html")
        host.show(a)
        host.didCommitLoad()
        host.receive(.ready(url: try url(a), title: "A", scroll: .zero, viewport: .zero))
        XCTAssertTrue(opened.isEmpty, "the page this host opened is no link")
        XCTAssertEqual(host.loadRevision, 1)
        host.setSelection("#cta")

        // The user clicks a link to b.html inside the page.
        host.didCommitLoad()
        let b = target("artifacts/a/b.html")
        host.receive(.ready(url: try url(b), title: "B", scroll: .zero, viewport: .zero))
        XCTAssertEqual(opened, [DesignPreviewShownPage(ref: "artifacts/a/b.html", version: nil)])
        XCTAssertEqual(host.shownRef, "artifacts/a/b.html")
        XCTAssertEqual(host.shownTitle, "B")
        XCTAssertNil(host.selection, "the new page starts with no selection")

        // The store adopts it as the selected page: it is on screen already.
        host.show(b)
        XCTAssertEqual(host.loadRevision, 1, "no reload")
        host.receive(.ready(url: try url(b), title: "B", scroll: .zero, viewport: .zero))
        XCTAssertEqual(opened.count, 1, "the same page again is no new link")
        host.show(target("artifacts/a/b.html", modifiedAt: 2))
        XCTAssertEqual(host.loadRevision, 2, "its next write loads it again")
    }

    func testALinkOutsideTheVariantsStaysShownUntilTheUserPicksAPage() throws {
        let host = DesignPreviewHost()
        var opened: [DesignPreviewShownPage] = []
        host.onNavigated = { opened.append($0) }
        let earlier = target("artifacts/a/a.html", version: "run-7")
        host.show(earlier)
        host.didCommitLoad()
        host.receive(.ready(url: try url(earlier), title: "A", scroll: .zero, viewport: .zero))
        XCTAssertEqual(host.shown, DesignPreviewShownPage(ref: "artifacts/a/a.html", version: "run-7"))

        host.didCommitLoad()
        let pricing = target("artifacts/a/pricing/index.html")
        host.receive(.ready(url: try url(pricing), title: "Pricing", scroll: .zero, viewport: .zero))
        XCTAssertEqual(opened.last, DesignPreviewShownPage(ref: "artifacts/a/pricing/index.html", version: nil), "the link left the earlier version")

        host.show(target("artifacts/a/a.html"))
        XCTAssertEqual(host.loadRevision, 1, "the version ending does not pull the reader back")
        host.show(target("artifacts/a/a.html", modifiedAt: 2))
        XCTAssertEqual(host.loadRevision, 1, "nor a write of the selected page")
        XCTAssertEqual(host.shownRef, "artifacts/a/pricing/index.html")

        host.show(target("artifacts/a/a.html", modifiedAt: 2, runtime: "r2"))
        XCTAssertEqual(host.loadRevision, 2, "a restarted runtime reloads what is shown")
        XCTAssertEqual(host.loadURL?.path, "/s1/artifacts/a/pricing/index.html")
        XCTAssertEqual(host.allowedFolder, "/s1/artifacts/a/", "confinement stays the opened page's folder")

        host.returnToTarget()
        XCTAssertEqual(host.loadRevision, 3)
        XCTAssertEqual(host.shownRef, "artifacts/a/a.html")
        host.returnToTarget()
        XCTAssertEqual(host.loadRevision, 3, "already shown")
    }

    func testTheReplacedPagesLastWordIsNoLink() throws {
        let host = DesignPreviewHost()
        var opened = 0
        host.onNavigated = { _ in opened += 1 }
        let a = target("artifacts/a/a.html")
        host.show(a)
        host.didCommitLoad()
        host.receive(.ready(url: try url(a), title: "A", scroll: .zero, viewport: .zero))
        let b = target("artifacts/a/b.html")
        host.show(b)
        host.receive(.ready(url: try url(a), title: "A", scroll: .zero, viewport: .zero))
        XCTAssertFalse(host.isReady, "the old page is on its way out")
        XCTAssertEqual(opened, 0)
        XCTAssertEqual(host.shownRef, "artifacts/a/b.html")
        host.didCommitLoad()
        host.receive(.ready(url: try url(b), title: "B", scroll: .zero, viewport: .zero))
        XCTAssertTrue(host.isReady)
        XCTAssertEqual(opened, 0)
    }

    func testAPageDialogIsAnsweredExactlyOnce() async {
        var answers: [(Bool, String?)] = []
        let prompt = DesignPreviewDialog(kind: .prompt, message: "Your name?", defaultText: "Ada", pageTitle: "Landing") {
            answers.append(($0, $1))
        }
        prompt.text = "Grace"
        prompt.answer(accept: true)
        prompt.dismiss()
        XCTAssertEqual(answers.count, 1, "WebKit's handler runs once")
        XCTAssertEqual(answers.first?.1, "Grace", "a prompt answers with its field")
        XCTAssertTrue(prompt.isAnswered)

        // The card's button answers, then the sheet closes: Cancel never follows.
        let host = DesignPreviewHost()
        var confirmed: [Bool] = []
        let confirm = DesignPreviewDialog(kind: .confirm, message: "Delete?", pageTitle: "") { accepted, text in
            confirmed.append(accepted)
            XCTAssertNil(text)
        }
        host.present(confirm)
        confirm.answer(accept: true)
        host.closeDialog()
        XCTAssertNil(host.dialog)
        for _ in 0..<5 { await Task.yield() }
        XCTAssertEqual(confirmed, [true])

        // Esc closes the sheet with no answer: Cancel.
        var escaped: [Bool] = []
        host.present(DesignPreviewDialog(kind: .confirm, message: "Leave?", pageTitle: "") { accepted, _ in escaped.append(accepted) })
        host.closeDialog()
        for _ in 0..<5 { await Task.yield() }
        XCTAssertEqual(escaped, [false])

        // A dialog of a page that goes away is cancelled at once.
        var replaced: [Bool] = []
        host.present(DesignPreviewDialog(kind: .alert, message: "Hi", pageTitle: "") { accepted, _ in replaced.append(accepted) })
        host.show(target("artifacts/a/a.html"))
        XCTAssertEqual(replaced, [false])
        XCTAssertNil(host.dialog)
        var superseded = 0
        host.present(DesignPreviewDialog(kind: .alert, message: "1", pageTitle: "") { _, _ in superseded += 1 })
        host.present(DesignPreviewDialog(kind: .alert, message: "2", pageTitle: "") { _, _ in })
        XCTAssertEqual(superseded, 1, "a newer dialog cancels the one still up")
        host.reset()
        XCTAssertNil(host.dialog)
    }

    func testAHostWithoutAPresenterAnswersEveryDialogAtOnce() {
        let host = DesignPreviewHost()
        host.cancelsDialogs = true
        var answers: [(Bool, String?)] = []
        for kind in [DesignPreviewDialog.Kind.alert, .confirm, .prompt] {
            host.present(DesignPreviewDialog(kind: kind, message: "?", defaultText: "x", pageTitle: "") { accepted, text in
                answers.append((accepted, text))
            })
            XCTAssertNil(host.dialog, "no card is left for nobody to answer")
        }
        XCTAssertEqual(answers.count, 3, "the page's script is released for each one")
        XCTAssertTrue(answers.allSatisfy { $0.0 == false && $0.1 == nil }, "the documented default is Cancel")
    }

    func testOnlyPagesAndSandboxedFilesShowAsADocument() {
        let sandbox = ["Content-Security-Policy": "default-src 'none'; sandbox"]
        XCTAssertTrue(DesignPreviewLoadPolicy.mayShow(mimeType: "text/html", headers: [:]))
        XCTAssertTrue(DesignPreviewLoadPolicy.mayShow(mimeType: "application/xhtml+xml", headers: [:]))
        XCTAssertTrue(DesignPreviewLoadPolicy.mayShow(mimeType: "image/svg+xml", headers: sandbox), "an image under the sandbox CSP")
        XCTAssertFalse(DesignPreviewLoadPolicy.mayShow(mimeType: "image/svg+xml", headers: [:]), "an active document with no sandbox")
        XCTAssertFalse(DesignPreviewLoadPolicy.mayShow(mimeType: "text/xml", headers: ["Content-Security-Policy": "default-src 'self'"]))
        XCTAssertFalse(DesignPreviewLoadPolicy.mayShow(mimeType: "text/html", headers: ["content-disposition": "attachment; filename=\"a.html\""]))
        XCTAssertFalse(DesignPreviewLoadPolicy.mayShow(mimeType: nil, headers: [:]))
    }

    func testTheProxyForwardsTheRuntimesPageHeadersAndNeverCaches() throws {
        let forwarded = DesignPreviewLoadPolicy.forwarded([
            "Content-Type": "text/css; charset=utf-8",
            "Content-Security-Policy": "default-src 'self'",
            "X-Content-Type-Options": "nosniff",
            "Content-Length": "12",
            "Content-Disposition": "attachment; filename=\"x.svg\"",
            "Cache-Control": "max-age=60",
            "Set-Cookie": "a=b"
        ])
        XCTAssertEqual(forwarded["Content-Disposition"], "attachment; filename=\"x.svg\"")
        XCTAssertEqual(forwarded["Content-Type"], "text/css; charset=utf-8")
        XCTAssertEqual(forwarded["Content-Security-Policy"], "default-src 'self'", "the runtime's CSP holds in the page")
        XCTAssertEqual(forwarded["X-Content-Type-Options"], "nosniff")
        XCTAssertEqual(forwarded["Cache-Control"], "no-store", "a reload after a write reads the assets again")
        XCTAssertNil(forwarded["Content-Length"])
        XCTAssertNil(forwarded["Set-Cookie"])
        XCTAssertTrue(DesignPreviewLoadPolicy.isSuperseded(URLError(.cancelled)))
        XCTAssertFalse(DesignPreviewLoadPolicy.isSuperseded(URLError(.cannotConnectToHost)))
        XCTAssertEqual(
            DesignPreviewSchemeHandler.pageRequest(try XCTUnwrap(URL(string: "mokun-design://preview/s/a.html"))).cachePolicy,
            .reloadIgnoringLocalAndRemoteCacheData
        )
    }

    func testTheHostReplaysItsStateAfterEveryLoadAndKeepsTheReadersPlace() {
        let host = DesignPreviewHost()
        let transport = RecordingTransport()
        host.transport = transport
        let first = DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1")
        host.show(first)
        XCTAssertEqual(host.loadRevision, 1)
        host.setMarkers([DesignPreviewMarker(n: 1, selector: "#a", label: nil)])
        host.setMode(.edit)
        XCTAssertTrue(transport.sent.isEmpty, "nothing goes to a page that is not ready")

        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: CGSize(width: 800, height: 600)))
        XCTAssertEqual(transport.kinds, ["setMarkers", "setPreviewStyles", "setSelection", "setMode"])
        host.receive(.scroll(CGPoint(x: 0, y: 900)))

        // The agent wrote the page again: same page, new version → back to where the reader was.
        transport.sent = []
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 2, runtimeInstance: "r1"))
        XCTAssertEqual(host.loadRevision, 2)
        XCTAssertFalse(host.isReady)
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        XCTAssertEqual(transport.kinds.last, "scrollTo")
        XCTAssertEqual(transport.sent.last?["y"] as? Double, 900)

        // Another page starts at the top.
        transport.sent = []
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/b/index.html", version: nil, modifiedAt: 2, runtimeInstance: "r1"))
        host.receive(.ready(url: "", title: "B", scroll: .zero, viewport: .zero))
        XCTAssertFalse(transport.kinds.contains("scrollTo"))
        XCTAssertEqual(host.loadRevision, 3)
        host.show(host.target)
        XCTAssertEqual(host.loadRevision, 3, "the same target never reloads")
    }

    func testPicksAndEscapeCountOnlyWhileAModeIsOnAndEndIt() throws {
        let host = DesignPreviewHost()
        var picks: [DesignPreviewPick] = []
        var escapes = 0
        host.onPicked = { picks.append($0) }
        host.onEscape = { escapes += 1 }
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        host.receive(.picked(pick))
        host.receive(.escape)
        XCTAssertTrue(picks.isEmpty, "a page script cannot pick on its own")
        XCTAssertEqual(escapes, 0)
        host.setMode(.edit)
        host.receive(.picked(pick))
        XCTAssertEqual(picks.count, 1)
        XCTAssertEqual(host.mode, DesignPreviewMode.none, "a pick ends the mode")
        host.setMode(.edit)
        host.receive(.escape)
        XCTAssertEqual(escapes, 1)
        XCTAssertEqual(host.mode, DesignPreviewMode.none)
    }

    func testTypingInThePageCountsOnlyForTheElementTheHostNamedAndSurvivesAReload() {
        let host = DesignPreviewHost()
        let transport = RecordingTransport()
        host.transport = transport
        var edited: [String] = []
        host.onTextEdited = { _, text, _ in edited.append(text) }
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1"))
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        host.receive(.textEdited(selector: "#cta", text: "forged"))
        XCTAssertTrue(edited.isEmpty, "a page script cannot edit on its own")

        host.setTextEditing(DesignTextEditing(selector: "#cta", text: "Start"))
        XCTAssertEqual(transport.kinds.last, "setTextEditing")
        host.receive(.textEdited(selector: "#other", text: "elsewhere"))
        host.receive(.textEdited(selector: "#cta", text: "Start now"))
        XCTAssertEqual(edited, ["Start now"])

        transport.sent = []
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 2, runtimeInstance: "r1"))
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        let again = transport.sent.first { $0["type"] as? String == "setTextEditing" }
        XCTAssertEqual(again?["text"] as? String, "Start now", "a reload keeps what was typed")

        host.setTextEditing(nil)
        XCTAssertEqual(transport.sent.last?["type"] as? String, "setTextEditing")
        XCTAssertTrue(transport.sent.last?["selector"] is NSNull)
    }

    func testAReloadedDeckComesBackToTheSlideTheReaderWasOn() {
        let host = DesignPreviewHost()
        let transport = RecordingTransport()
        host.transport = transport
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1"))
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        host.receive(.deck(index: 3, total: 6))

        transport.sent = []
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 2, runtimeInstance: "r1"))
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        XCTAssertEqual(transport.kinds.last, "deckGo")
        XCTAssertEqual(transport.sent.last?["command"] as? String, "goto")
        XCTAssertEqual(transport.sent.last?["index"] as? Int, 3)

        // Another page starts on its first slide.
        transport.sent = []
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/b/index.html", version: nil, modifiedAt: 2, runtimeInstance: "r1"))
        host.receive(.ready(url: "", title: "B", scroll: .zero, viewport: .zero))
        XCTAssertFalse(transport.kinds.contains("deckGo"))
    }

    func testOpenPinsBecomeNumberedMarkers() throws {
        let pins = DesignPins.decode(try JSONSerialization.jsonObject(with: Data("""
        {"revision": 1, "comments": [
          {"id": "a", "anchor": {"selector": "#a", "label": "A"}, "text": "x"},
          {"id": "b", "anchor": {"selector": "#b"}, "text": "y", "resolved": true},
          {"id": "c", "anchor": {"selector": "#c", "label": "C"}, "text": "z"}
        ]}
        """.utf8)))
        XCTAssertEqual(DesignPreviewMarker.openPins(pins), [
            DesignPreviewMarker(n: 1, selector: "#a", label: "A"),
            DesignPreviewMarker(n: 2, selector: "#c", label: "C")
        ], "the numbers the Comments panel shows")
    }
}

private func target(
    _ ref: String, version: String? = nil, modifiedAt: Double = 1, runtime: String = "r1"
) -> DesignPreviewTarget {
    DesignPreviewTarget(sessionId: "s1", ref: ref, version: version, modifiedAt: modifiedAt, runtimeInstance: runtime)
}

/// What the agent reports as `location.href` for `target`.
@MainActor
private func url(_ target: DesignPreviewTarget) throws -> String {
    try XCTUnwrap(target.url).absoluteString
}

/// Reads `contracts/design-preview-agent.json`.
enum DesignPreviewAgentFixture {
    static func load() throws -> [String: Any] {
        // MokunTests/… → packages/swift-gui → packages → repo root
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/design-preview-agent.json")
        let data = try Data(contentsOf: root)
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    /// The fixture's `picked` example for `purpose`.
    static func pick(purpose: String) throws -> DesignPreviewPick? {
        let messages = try load()["agentToHost"] as? [[String: Any]] ?? []
        for message in messages where message["type"] as? String == "picked" && message["purpose"] as? String == purpose {
            if case .picked(let pick) = DesignPreviewAgentMessage.decode(message) { return pick }
        }
        return nil
    }
}

@MainActor
private final class RecordingTransport: DesignPreviewTransport {
    var sent: [[String: Any]] = []
    var kinds: [String] { sent.compactMap { $0["type"] as? String } }

    func deliver(_ message: [String: Any]) { sent.append(message) }
}

/// The page agent in a real web view: it runs in its own content world, so the
/// page can neither see it nor post as it, and it still reads and answers.
@MainActor
final class DesignPreviewAgentWorldTests: XCTestCase {
    private final class Inbox: NSObject, WKScriptMessageHandler {
        var messages: [[String: Any]] = []

        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            if let body = message.body as? [String: Any] { messages.append(body) }
        }

        func first(_ kind: String) -> [String: Any]? { messages.first { $0["type"] as? String == kind } }
    }

    func testTheAgentReadsAndAnswersInItsOwnWorldOutOfThePagesReach() async throws {
        let inbox = Inbox()
        let configuration = WKWebViewConfiguration()
        DesignPreviewAgentWorld.install(in: configuration, handler: inbox)
        let webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 400, height: 300), configuration: configuration)
        let window = NSWindow(contentRect: webView.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.contentView = webView
        webView.loadHTMLString(
            """
            <!doctype html><html><head><title>Landing</title></head><body style="margin:0">
            <button id="go" style="position:absolute;left:0;top:0;width:200px;height:100px">Go</button></body></html>
            """,
            baseURL: nil
        )
        await waitUntil { inbox.first("ready") != nil }
        XCTAssertEqual(inbox.first("ready")?["title"] as? String, "Landing", "the embedded agent boots and reports the page")

        let pageSees = try await webView.evaluateJavaScript(
            "[typeof window.mokunDesignPreview, typeof (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.mokunDesignPreview)].join(',')"
        )
        XCTAssertEqual(pageSees as? String, "undefined,undefined", "the page has neither the agent nor its message handler")
        let forged = try await webView.evaluateJavaScript(
            "try { window.webkit.messageHandlers.mokunDesignPreview.postMessage({type:'escape'}); 'posted' } catch (error) { 'blocked' }"
        )
        XCTAssertEqual(forged as? String, "blocked")
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertNil(inbox.first("escape"), "a forged message never reaches the host")

        _ = try await webView.callAsyncJavaScript(
            "window.mokunDesignPreview.receive(msg)",
            arguments: ["msg": ["type": "setMode", "mode": "edit"]],
            in: nil,
            contentWorld: DesignPreviewAgentWorld.world
        )
        _ = try await webView.evaluateJavaScript("""
            const go = document.getElementById('go');
            for (const kind of ['mousedown', 'mouseup', 'click']) {
                go.dispatchEvent(new MouseEvent(kind, { bubbles: true, cancelable: true, button: 0 }));
            }
            1
            """)
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertNil(inbox.first("picked"), "an input the page dispatched itself is not the user's pick")

        try await webView.trustedClick(x: 50, y: 50)
        await waitUntil { inbox.first("picked") != nil }
        XCTAssertEqual(inbox.first("picked")?["purpose"] as? String, "edit", "the host's mode reaches the agent and a pick comes back")
        XCTAssertEqual(inbox.first("picked")?["selector"] as? String, "#go")
    }
}
