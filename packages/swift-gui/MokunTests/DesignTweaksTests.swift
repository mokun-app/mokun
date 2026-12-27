import XCTest
@testable import Mokun

/// Fine-tune's declared controls (runtime `design/design-tweaks.ts`), the
/// merge of their previews, the Edit panel's spacing helpers and the export
/// formats the runtime offers. Tauri pins the same shapes in
/// `domain/design-tweaks.test.ts`.
@MainActor
final class DesignTweaksTests: XCTestCase {
    private static let page = ##"""
    {"success": true,
     "tokens": [
       {"name": "--accent", "value": "#d9480f", "kind": "color"},
       {"name": "--density", "value": "1", "kind": "number"},
       {"name": "--gap", "value": "16px", "kind": "length"}],
     "tweaks": [
       {"id": "density", "label": "Dichte", "kind": "range", "var": "--density", "min": 0.8, "max": 1.4, "step": 0.05, "unit": "", "value": 1},
       {"id": "accent", "label": "Akzent", "kind": "color", "var": "--accent", "value": "#d9480f"},
       {"id": "hero", "label": "Hero", "kind": "select", "attribute": "data-hero",
        "options": [{"label": "Geteilt", "value": "split"}, {"label": "Zentriert", "value": "centered"}], "value": "split"},
       {"id": "motion", "label": "Bewegung", "kind": "toggle", "attribute": "data-motion", "on": "on", "off": "off", "value": null, "default": true},
       {"id": "bad", "label": "x", "kind": "slider", "var": "--x"},
       {"id": "both", "label": "y", "kind": "color", "var": "--y", "attribute": "data-y"},
       {"label": "no id", "kind": "color", "var": "--z"}]}
    """##

    private func json(_ text: String) throws -> Any {
        try JSONSerialization.jsonObject(with: Data(text.utf8))
    }

    private func decoded() throws -> DesignPageTokens {
        DesignPageTokens.decode(try json(Self.page))
    }

    // MARK: Wire

    func testDeclaredControlsDecodeInDeclaredOrderAndDropWhatIsNotOne() throws {
        let page = try decoded()
        XCTAssertEqual(page.tweaks.map(\.id), ["density", "accent", "hero", "motion"])
        XCTAssertEqual(page.tweaks[0].label, "Dichte", "labels arrive in the user's language")
        XCTAssertEqual(page.tweaks[0].value, .number(1))
        XCTAssertEqual(page.tweaks[0].step, 0.05)
        XCTAssertEqual(page.tweaks[2].options.map(\.label), ["Geteilt", "Zentriert"])
        XCTAssertEqual(page.tweaks[3].value, .flag(true), "the declared default stands in for a value the page does not hold")
        XCTAssertEqual(page.tweaks[3].attribute, "data-motion")
        XCTAssertNil(page.tweaks[3].cssVariable)
        XCTAssertEqual(page.count, 3 + 4)
    }

    func testTokensATweakControlsAreNotOfferedTwice() throws {
        let page = try decoded()
        XCTAssertEqual(page.tokens.map(\.name), ["--accent", "--density", "--gap"])
        XCTAssertEqual(page.untweakedTokens.map(\.name), ["--gap"])
        XCTAssertEqual(DesignPageTokens.decode(try json(#"{"success": true}"#)).count, 0, "an older runtime sends no tweaks")
    }

    func testValuesReadBooleansBeforeNumbers() throws {
        XCTAssertEqual(DesignTweakValue.decode(true), .flag(true))
        XCTAssertEqual(DesignTweakValue.decode(1), .number(1))
        XCTAssertEqual(DesignTweakValue.decode("#fff"), .text("#fff"))
        XCTAssertNil(DesignTweakValue.decode(NSNull()))
        XCTAssertEqual(DesignTweakValue.number(1.2).wireValue as? Double, 1.2)
        XCTAssertEqual(
            DesignEditRequest.tweak(id: "motion", value: .flag(false)).wireValue as NSDictionary,
            ["kind": "tweak", "id": "motion", "value": false] as NSDictionary
        )
    }

    func testRangeValuesPrintWithTheirStepAndUnit() throws {
        let density = try decoded().tweaks[0]
        XCTAssertEqual(density.formatted(1.05), "1.05")
        let width = DesignTweak.decodeList(try json(##"""
        {"tweaks": [{"id": "w", "label": "W", "kind": "range", "var": "--w", "min": 8, "max": 64, "unit": "px"}]}
        """##))
        XCTAssertEqual(width.first?.step, 2.8, "the runtime derives a step when the page gives none; the client keeps it")
        XCTAssertEqual(width.first?.formatted(24), "24px")
    }

    func testAnEditAnswerKeepsAttributeRemovals() throws {
        let answer = DesignEditAnswer.decode(try XCTUnwrap(json(##"""
        {"success": true, "css": "", "attributes": {"data-hero": "centered", "data-motion": null}}
        """##) as? [String: Any]))
        XCTAssertEqual(answer.attributes, ["data-hero": "centered", "data-motion": nil])
        XCTAssertEqual(answer.attributes?.keys.sorted(), ["data-hero", "data-motion"], "null is a removal, not a missing key")
    }

    // MARK: Merging previews

    func testDeclarationsAreReadByWholeName() {
        let css = ":root { --ab: 2px; --a: 1px; }\n:root { --a: 3px; }"
        XCTAssertEqual(DesignTweakDrafts.declaration(of: "--a", in: css), "--a: 3px;", "the last one wins, as in CSS")
        XCTAssertEqual(DesignTweakDrafts.declaration(of: "--ab", in: css), "--ab: 2px;")
        XCTAssertNil(DesignTweakDrafts.declaration(of: "--b", in: css))
        XCTAssertEqual(DesignTweakDrafts.declaration(of: "--c", in: ":root { --c: calc(1px + 2px); }"), "--c: calc(1px + 2px);")
    }

    func testSeveralDraftedControlsShareOnePreview() throws {
        let tweaks = try decoded().tweaks
        var drafts = DesignTweakDrafts()
        // The runtime answers saved edits plus the one control it was asked about.
        drafts.record(DesignEditAnswer(css: ":root { --accent: #111111; --density: 1.2; }"), for: tweaks[0])
        drafts.record(DesignEditAnswer(css: ":root { --accent: #ff0000; }"), for: tweaks[1])
        XCTAssertEqual(
            drafts.composedCSS,
            ":root { --accent: #ff0000; }\n:root { --accent: #ff0000; --density: 1.2; }",
            "the accent draft is not lost to the saved accent the density answer carried"
        )
        drafts.record(DesignEditAnswer(css: "", attributes: ["data-hero": "centered"]), for: tweaks[2])
        drafts.record(DesignEditAnswer(css: "", attributes: ["data-motion": nil]), for: tweaks[3])
        XCTAssertEqual(drafts.composedAttributes, ["data-hero": "centered", "data-motion": nil])
        drafts.record(DesignEditAnswer(css: "", attributes: ["data-motion": "on"]), for: tweaks[3])
        XCTAssertEqual(drafts.composedAttributes, ["data-hero": "centered", "data-motion": "on"], "a later answer replaces a removal")
    }

    func testRawTokenDraftsAndControlsDoNotEraseEachOther() throws {
        let tweaks = try decoded().tweaks
        var drafts = DesignTweakDrafts()
        drafts.setTokensCSS(":root { --gap: 24px; }")
        drafts.record(DesignEditAnswer(css: ":root { --density: 1.3; }"), for: tweaks[0])
        XCTAssertEqual(drafts.composedCSS, ":root { --gap: 24px; }\n:root { --density: 1.3; }")
        XCTAssertNil(DesignTweakDrafts().composedCSS)
        XCTAssertNil(DesignTweakDrafts().composedAttributes)
    }

    // MARK: Store

    private func openFineTune(_ client: DesignClientFake) async throws -> DesignTabStore {
        client.pageTokens = try decoded().tokens
        client.pageTweaks = try decoded().tweaks
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.edits.tweakDebounce = .zero
        store.edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        await store.edits.startTweaks()
        return store
    }

    func testFineTuneShowsDeclaredControlsFirstAndCountsThem() async throws {
        let client = DesignClientFake()
        let store = try await openFineTune(client)
        XCTAssertEqual(store.edits.tweaks.map(\.id), ["density", "accent", "hero", "motion"])
        XCTAssertEqual(store.edits.tokens.map(\.name), ["--gap"])
        XCTAssertEqual(store.edits.pageTokenCount, 7)
        XCTAssertEqual(store.edits.tweakValue(store.edits.tweaks[0]), .number(1))
    }

    func testAControlPreviewsLiveAndAttributesGoToTheAgent() async throws {
        let client = DesignClientFake()
        client.previewAnswer = { edit in
            guard case .tweak(let id, let value) = edit else { return DesignEditAnswer(css: "") }
            switch id {
            case "density": return DesignEditAnswer(css: ":root { --density: \(value.number ?? 0); }")
            default: return DesignEditAnswer(css: "", attributes: ["data-hero": value.text])
            }
        }
        let store = try await openFineTune(client)
        let edits = store.edits
        edits.setTweak(edits.tweaks[0], .number(1.2))
        edits.setTweak(edits.tweaks[2], .text("centered"))
        await waitUntil { store.preview.previewCSS != nil && store.preview.previewAttributes != nil }
        XCTAssertEqual(client.edited.filter(\.preview).map(\.edit), [
            .tweak(id: "density", value: .number(1.2)),
            .tweak(id: "hero", value: .text("centered"))
        ], "no control's preview is dropped for another's")
        XCTAssertEqual(store.preview.previewCSS, ":root { --density: 1.2; }", "the density draft survives the hero answer")
        XCTAssertEqual(store.preview.previewAttributes, ["data-hero": "centered"])
        XCTAssertTrue(edits.hasChanges)

        edits.cancel()
        XCTAssertNil(store.preview.previewCSS, "cancel restores the page's own styles")
        XCTAssertNil(store.preview.previewAttributes, "and its own attributes")
        XCTAssertFalse(edits.hasChanges)
    }

    func testASliderDragAsksForOnePreviewPerPause() async throws {
        let client = DesignClientFake()
        let store = try await openFineTune(client)
        let edits = store.edits
        edits.tweakDebounce = .milliseconds(60)
        var last = 0.0
        for step in 0...8 {
            last = 0.8 + Double(step) * 0.05
            edits.setTweak(edits.tweaks[0], .number(last))
        }
        XCTAssertEqual(edits.tweakValue(edits.tweaks[0]).number ?? 0, 1.2, accuracy: 0.0001, "the control follows the drag at once")
        XCTAssertTrue(client.edited.isEmpty, "nothing is asked for while the control is moving")
        await waitUntil { !client.edited.isEmpty }
        try? await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(client.edited.count, 1)
        XCTAssertEqual(client.edited.first?.edit, .tweak(id: "density", value: .number(last)))
    }

    func testASwitchPreviewsAtOnce() async throws {
        let client = DesignClientFake()
        let store = try await openFineTune(client)
        store.edits.tweakDebounce = .seconds(30)
        store.edits.setTweak(store.edits.tweaks[3], .flag(false))
        await waitUntil { !client.edited.isEmpty }
        XCTAssertEqual(client.edited.first?.edit, .tweak(id: "motion", value: .flag(false)))
    }

    func testAFlushWritesEveryDraftedControlInThePagesOrder() async throws {
        let client = DesignClientFake()
        let store = try await openFineTune(client)
        let edits = store.edits
        edits.settle = .seconds(60)
        edits.setTweak(edits.tweaks[3], .flag(false))
        edits.setTweak(edits.tweaks[0], .number(1.3))
        edits.setToken("--gap", "20px")
        await edits.flush()
        let written = client.edited.filter { !$0.preview }.map(\.edit)
        XCTAssertEqual(written, [
            .tokens(["--gap": "20px"]),
            .tweak(id: "density", value: .number(1.3)),
            .tweak(id: "motion", value: .flag(false))
        ], "raw tokens, then the controls in the page's order")
        XCTAssertEqual(edits.mode, .tweaking, "Fine-tune stays open on the page's new values")
        XCTAssertFalse(edits.hasChanges)
    }

    func testARefusedControlKeepsTheDraftAndSaysWhy() async throws {
        let client = DesignClientFake()
        let store = try await openFineTune(client)
        store.edits.settle = .seconds(60)
        store.edits.setTweak(store.edits.tweaks[2], .text("centered"))
        client.editFailure = "That value is not one of the choices."
        await store.edits.flush()
        XCTAssertEqual(store.edits.error, "That value is not one of the choices.")
        XCTAssertTrue(store.edits.hasChanges)
    }

    // MARK: Edit panel

    func testSpacingValuesReadAsPixelsOnlyWhenTheyAreOne() {
        XCTAssertEqual(DesignStyleLength.pixels("12px"), 12)
        XCTAssertEqual(DesignStyleLength.pixels(" 0px "), 0)
        XCTAssertEqual(DesignStyleLength.pixels("1.5"), 1.5)
        XCTAssertNil(DesignStyleLength.pixels("12px 24px"))
        XCTAssertNil(DesignStyleLength.pixels("1rem"))
        XCTAssertNil(DesignStyleLength.pixels("normal"))
        XCTAssertNil(DesignStyleLength.pixels(""))
        XCTAssertEqual(DesignStyleLength.css(12), "12px")
        XCTAssertEqual(DesignStyleLength.css(-3), "0px")
        XCTAssertEqual(DesignStyleLength.css(2.456), "2.46px")
    }

    func testDisplayChoicesKeepWhatTheElementComputes() {
        XCTAssertEqual(DesignDisplayChoice.options(including: "flex"), DesignDisplayChoice.values)
        XCTAssertEqual(DesignDisplayChoice.options(including: "table").last, "table")
        XCTAssertEqual(DesignDisplayChoice.options(including: ""), DesignDisplayChoice.values)
        XCTAssertFalse(DesignDisplayChoice.values.contains("none"), "a hidden element could not be picked again")
    }

    func testTheEditPanelsPropertiesAllReachThePreview() async throws {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.edits.settle = .seconds(60)
        store.edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        let anchor = try XCTUnwrap(DesignPinAnchor.decode(try json(#"{"selector": ".card", "label": "Card"}"#)))
        store.edits.begin(DesignEditTarget(anchor: anchor, text: nil, style: ["padding": "12px 24px", "display": "block"]))
        for (name, value) in [("padding", "8px"), ("margin", "4px 0"), ("border-radius", "12px"), ("gap", "10px"), ("display", "grid")] {
            store.edits.setStyle(name, value)
        }
        await waitUntil { store.preview.previewCSS != nil }
        await store.edits.flush()
        XCTAssertEqual(
            client.edited.filter { !$0.preview }.map(\.edit),
            [.style(selector: ".card", props: ["padding": "8px", "margin": "4px 0", "border-radius": "12px", "gap": "10px", "display": "grid"])]
        )
    }

    // MARK: Export

    func testBothPowerPointFormatsSaveAsPptx() {
        XCTAssertEqual(DesignExportFormat.pptx.label, "PowerPoint (editable)")
        XCTAssertEqual(DesignExportFormat.pptxImage.label, "PowerPoint (pictures)")
        XCTAssertEqual(DesignExportFormat.pptxImage.rawValue, "pptx_image")
        XCTAssertEqual(DesignExportFormat.pptxImage.fileName(for: "artifacts/deck/index.html"), "index.pptx")
        XCTAssertEqual(DesignExportFormat.pptx.fileName(for: "artifacts/deck/index.html"), "index.pptx")
        XCTAssertFalse(DesignExportFormat.pptxImage.isRecording)
    }

    func testAnUnknownExportFormatIsLeftOut() throws {
        let units = DesignPreviewUnit.decodeList(try json(##"""
        {"units": [{"sessionId": "s1", "unit": "artifacts/deck", "modifiedAt": 1,
          "exports": ["pdf", "pptx", "pptx_image", "keynote", "mp4"],
          "pages": [{"ref": "artifacts/deck/index.html", "absolutePath": "/c/s1/artifacts/deck/index.html", "modifiedAt": 1}]}]}
        """##))
        XCTAssertEqual(units.first?.offeredExports, [.pdf, .pptx, .pptxImage, .mp4])
    }

    func testExportNotesNameTheSlidesThatStayedPictures() {
        XCTAssertEqual(DesignExportNote.parse("image-only-slides=2,5"), DesignExportNote(imageOnlySlides: [2, 5]))
        XCTAssertNil(DesignExportNote.parse("image-only-slides="))
        XCTAssertNil(DesignExportNote.parse("something-else=1"), "an unknown note says nothing")
        XCTAssertNil(DesignExportNote.parse(nil))
        XCTAssertTrue(DesignExportNote(imageOnlySlides: [2, 5]).text.contains("2"))
    }

    func testExportNotesNameTheFontsThatCouldNotBeEmbedded() {
        XCTAssertEqual(
            DesignExportNote.parse("image-only-slides=2;missing-fonts=Nunito,Brand%20Sans"),
            DesignExportNote(imageOnlySlides: [2], missingFonts: ["Nunito", "Brand Sans"])
        )
        XCTAssertEqual(DesignExportNote.parse("missing-fonts=Zeta"), DesignExportNote(missingFonts: ["Zeta"]))
        XCTAssertNil(DesignExportNote.parse("missing-fonts="))
        let text = DesignExportNote(imageOnlySlides: [3], missingFonts: ["Brand Sans"]).text
        XCTAssertTrue(text.contains("Brand Sans"))
        XCTAssertTrue(text.contains(" · "), "both remarks share the line")
    }

    func testExportNotesNameTheChartsThatStayedPictures() {
        XCTAssertEqual(
            DesignExportNote.parse("chart-fallbacks=3:data,5:kind,x:y"),
            DesignExportNote(chartFallbacks: [
                DesignExportNote.SlideFallback(slide: 3, reason: "data"),
                DesignExportNote.SlideFallback(slide: 5, reason: "kind")
            ])
        )
        XCTAssertNil(DesignExportNote.parse("chart-fallbacks="))
        let text = DesignExportNote(chartFallbacks: [
            DesignExportNote.SlideFallback(slide: 5, reason: "kind"),
            DesignExportNote.SlideFallback(slide: 3, reason: "data"),
            DesignExportNote.SlideFallback(slide: 5, reason: "layout")
        ]).text
        XCTAssertTrue(text.contains("3") && text.contains("5"))
    }

    func testExportNotesNameTheTablesThatStayedTextAndPictures() {
        XCTAssertEqual(
            DesignExportNote.parse("table-fallbacks=2:content,4:paint,x:y"),
            DesignExportNote(tableFallbacks: [
                DesignExportNote.SlideFallback(slide: 2, reason: "content"),
                DesignExportNote.SlideFallback(slide: 4, reason: "paint")
            ])
        )
        XCTAssertNil(DesignExportNote.parse("table-fallbacks="))
        let text = DesignExportNote(tableFallbacks: [
            DesignExportNote.SlideFallback(slide: 4, reason: "paint"),
            DesignExportNote.SlideFallback(slide: 2, reason: "content"),
            DesignExportNote.SlideFallback(slide: 4, reason: "layout")
        ]).text
        XCTAssertTrue(text.contains("2") && text.contains("4"))
    }

    func testExportNotesNameTheTemplateTheDeckWasBuiltOn() {
        XCTAssertEqual(
            DesignExportNote.parse("image-only-slides=3;template=Northwind%20Corporate%2C%20v2.potx;template-layout-fallbacks=2,5,x;template-letterboxed=4:3"),
            DesignExportNote(
                imageOnlySlides: [3],
                template: "Northwind Corporate, v2.potx",
                templateLayoutFallbacks: [2, 5],
                templateLetterboxed: "4:3"
            )
        )
        XCTAssertNil(DesignExportNote.parse("template="))
        XCTAssertNil(DesignExportNote.parse("template-layout-fallbacks="))
        XCTAssertNil(DesignExportNote.parse("template-letterboxed=wide"), "a ratio is two numbers around a colon")
        XCTAssertEqual(DesignExportNote.parse("template=a.potx")?.templateLetterboxed, nil)
        let text = DesignExportNote(
            template: "Northwind.potx", templateLayoutFallbacks: [5, 2], templateLetterboxed: "4:3"
        ).text
        XCTAssertTrue(text.contains("Northwind.potx"))
        XCTAssertTrue(text.contains("2") && text.contains("5"))
        XCTAssertTrue(text.contains("4:3"))
        XCTAssertEqual(text.components(separatedBy: " · ").count, 3, "one remark each, on the one line")
    }

    func testExportNotesSayWhyAVideoIsSilent() {
        let reasons: [DesignExportNote.SoundSkipped] = [.opus, .encoder, .failed]
        for reason in reasons {
            let note = DesignExportNote.parse("sound-skipped=\(reason.rawValue)")
            XCTAssertEqual(note, DesignExportNote(soundSkipped: reason))
            XCTAssertEqual(note?.text, reason.message)
        }
        XCTAssertEqual(Set(reasons.map(\.message)).count, 3)
        XCTAssertNil(DesignExportNote.parse("sound-skipped="))
        XCTAssertNil(DesignExportNote.parse("sound-skipped=somethingelse"), "an unknown reason says nothing")
    }

    func testTheSavedNoticeCarriesTheExportNote() async throws {
        let client = DesignClientFake()
        client.exportNote = DesignExportNote(imageOnlySlides: [3])
        client.previews = DesignPreviewUnit.decodeList(try json(##"""
        {"units": [{"sessionId": "s1", "unit": "artifacts/deck", "modifiedAt": 1,
          "pages": [{"ref": "artifacts/deck/index.html", "absolutePath": "/c/s1/artifacts/deck/index.html", "modifiedAt": 1}]}]}
        """##))
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1")
        await waitUntil { store.selectedPage != nil }
        let target = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-export-\(UUID().uuidString).pptx")
        defer { try? FileManager.default.removeItem(at: target) }
        store.chooseSaveURL = { _ in target }
        store.export(.pptx)
        await waitUntil { store.notice != nil }
        XCTAssertEqual(client.exports.first?.format, .pptx)
        XCTAssertTrue(store.notice?.text.contains(target.lastPathComponent) == true)
        XCTAssertTrue(store.notice?.text.contains(" · ") == true, "the note follows the saved line")
    }
}
