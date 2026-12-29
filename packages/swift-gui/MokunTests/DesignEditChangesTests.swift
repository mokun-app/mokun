import XCTest
@testable import Mokun

@MainActor
final class DesignEditChangesTests: XCTestCase {
    private func target(text: String? = "Roadmap", style: [String: String] = [:]) -> DesignEditTarget {
        DesignEditTarget(
            anchor: DesignPinAnchor(
                selector: "h1", label: "Heading", rect: DesignPreviewRect(x: 0, y: 0, width: 100, height: 40),
                viewportWidth: 1280, viewportHeight: 800
            ),
            text: text,
            style: style
        )
    }

    private let accent = DesignToken(name: "--accent", value: "#d9480f", kind: .color, edited: false)
    private let ink = DesignToken(name: "--ink", value: "rgb(17, 24, 39)", kind: .color, edited: false)
    private let radius = DesignToken(name: "--radius", value: "8px", kind: .length, edited: false)

    func testAnElementWithTextOffersTypeAndAnyOtherOnlyItsBackground() {
        XCTAssertEqual(DesignElementKind(target(text: "Roadmap")), .text)
        XCTAssertEqual(DesignElementKind(target(text: nil)), .box)
    }

    func testTheSectionsOfAKindGroupItsFieldsOnceEach() {
        let text = DesignElementKind.text.sections
        XCTAssertEqual(text.map(\.section), [.text, .color, .spacing, .corners, .more])
        XCTAssertEqual(text.map(\.fields), [
            [.size, .weight, .alignment], [.color], [.padding, .margin], [.radius], [.gap, .layout],
        ])
        let box = DesignElementKind.box.sections
        XCTAssertEqual(box.map(\.section), [.color, .spacing, .corners, .more], "a box has no Text section")
        XCTAssertEqual(box.map(\.fields), [[.background], [.padding, .margin], [.radius], [.gap, .layout]])
        for kind in [DesignElementKind.text, .box] {
            let all = kind.sections.flatMap(\.fields)
            XCTAssertEqual(Set(all).count, all.count, "every control is offered once")
        }
    }

    func testTheElementNameLeavesItsTextToTheCaptionAndTheCaptionIsTheFirstLine() {
        XCTAssertEqual(DesignElementName.title("h1 · Welcome"), "Heading")
        XCTAssertEqual(DesignElementName.title("button#buy"), "Button")
        XCTAssertEqual(DesignElementName.title("Hero"), "Hero")
        XCTAssertEqual(DesignEditChanges.excerpt(of: target(text: "Roadmap\nQ3")), "Roadmap")
        XCTAssertEqual(DesignEditChanges.excerpt(of: target(text: String(repeating: "a", count: 90)), limit: 10), "aaaaaaaaaa…")
        XCTAssertNil(DesignEditChanges.excerpt(of: target(text: nil)))
        XCTAssertNil(DesignEditChanges.excerpt(of: target(text: "  ")))
    }

    func testSwatchesFoldIntoTheLastCellOnlyWhenTheyDoNotFitTwoRows() {
        XCTAssertEqual(DesignColorChoice.shown(total: 8, perRow: 4, rows: 2, expanded: false), 8)
        XCTAssertEqual(DesignColorChoice.shown(total: 9, perRow: 4, rows: 2, expanded: false), 7, "one cell becomes +N")
        XCTAssertEqual(DesignColorChoice.shown(total: 9, perRow: 4, rows: 2, expanded: true), 9)
        XCTAssertEqual(DesignColorChoice.shown(total: 3, perRow: 0, rows: 2, expanded: false), 1, "a row is at least one cell")
    }

    func testBoldReadsOnFromSemiboldAndTogglesBetween700And400() {
        for css in ["600", "700", "800", "bold", "bolder", " 700 "] { XCTAssertTrue(DesignFontWeight.isBold(css), css) }
        for css in ["400", "500", "normal", "lighter", "", "300"] { XCTAssertFalse(DesignFontWeight.isBold(css), css) }
        XCTAssertEqual(DesignFontWeight.toggled("400"), "700")
        XCTAssertEqual(DesignFontWeight.toggled("normal"), "700")
        XCTAssertEqual(DesignFontWeight.toggled("600"), "400", "semibold counts as on, so the toggle turns it off")
        XCTAssertEqual(DesignFontWeight.toggled("700"), "400")
    }

    func testAnElementWithInlineMarkupIsTextToo() {
        let runs = DesignEditTarget(anchor: target().anchor, text: nil, style: [:], runs: ["Ada:", " wrote it"])
        XCTAssertEqual(DesignElementKind(runs), .text)
    }

    func testTheSizeStepsByOnePixelWithinItsRange() {
        XCTAssertEqual(DesignFontSize.points("32px"), 32)
        XCTAssertEqual(DesignFontSize.points("17.6px"), 18)
        XCTAssertEqual(DesignFontSize.points("larger"), 16, "an unreadable size starts from the browser default")
        XCTAssertEqual(DesignFontSize.stepped("32px", by: -1), "31px")
        XCTAssertEqual(DesignFontSize.stepped("6px", by: -1), "6px")
        XCTAssertEqual(DesignFontSize.stepped("200px", by: 1), "200px")
    }

    func testOnlyDrawableColorTokensAreSwatches() {
        let calc = DesignToken(name: "--mixed", value: "color-mix(in srgb, red, blue)", kind: .color, edited: false)
        XCTAssertEqual(DesignColorChoice.swatches([accent, radius, calc, ink]).map(\.name), ["--accent", "--ink"])
    }

    func testAColorIsATokenByItsReferenceOrByDrawingTheSameColor() {
        let tokens = [ink, accent, radius]
        XCTAssertEqual(DesignColorChoice.token(of: "var(--accent)", in: tokens)?.name, "--accent")
        XCTAssertEqual(DesignColorChoice.token(of: "rgb(217, 72, 15)", in: tokens)?.name, "--accent", "the computed color of an element that uses the token")
        XCTAssertEqual(DesignColorChoice.token(of: "#111827", in: tokens)?.name, "--ink", "tokens may be written in another notation")
        XCTAssertNil(DesignColorChoice.token(of: "rgb(1, 2, 3)", in: tokens))
        XCTAssertNil(DesignColorChoice.token(of: "var(--radius)", in: tokens), "a length is no color")
        XCTAssertEqual(DesignColorChoice.reference(accent), "var(--accent)")
    }

    func testEditReadsThePagesColorsAndSavesATokenBesideTheElementsStyle() async throws {
        let client = DesignClientFake()
        client.pageTokens = [accent, radius]
        let edits = DesignEditStore()
        edits.settle = .seconds(60)
        edits.client = client
        edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        edits.begin(target(style: ["color": "rgb(217, 72, 15)"]))
        for _ in 0..<40 where edits.tokens.isEmpty { await Task.yield() }
        XCTAssertEqual(edits.tokens.map(\.name), ["--accent", "--radius"], "the page's tokens are read for the swatches")

        edits.setStyle("background-color", DesignColorChoice.reference(accent))
        edits.setToken("--accent", "#000000")
        await edits.flush()
        XCTAssertEqual(client.edited.filter { !$0.preview }.map(\.edit), [
            .style(selector: "h1", props: ["background-color": "var(--accent)"]),
            .tokens(["--accent": "#000000"])
        ])
        XCTAssertEqual(edits.mode, .editing, "the session stays open on the written values")
        XCTAssertFalse(edits.hasChanges)
    }
}
