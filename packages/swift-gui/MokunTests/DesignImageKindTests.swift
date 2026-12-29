import XCTest
@testable import Mokun

/// A picked picture: its facts from the page agent, the element kind that shows replace, fit and alt text,
/// and the edits those controls make.
@MainActor
final class DesignImageKindTests: XCTestCase {
    private func imagePick() throws -> DesignPreviewPick {
        let messages = try DesignPreviewAgentFixture.load()["agentToHost"] as? [[String: Any]] ?? []
        let message = try XCTUnwrap(messages.first { $0["type"] as? String == "picked" && $0["image"] != nil })
        guard case .picked(let pick) = DesignPreviewAgentMessage.decode(message) else {
            XCTFail("the fixture's image pick does not decode")
            throw CancellationError()
        }
        return pick
    }

    private func target(of pick: DesignPreviewPick) throws -> DesignEditTarget {
        let anchor = try XCTUnwrap(pick.anchor)
        return DesignEditTarget(anchor: anchor, text: pick.text, style: pick.style, runs: pick.runs, image: pick.image)
    }

    // MARK: Facts

    func testTheContractsImagePickDecodesItsFacts() throws {
        let image = try XCTUnwrap(try imagePick().image)
        XCTAssertEqual(image.selector, "#hero > img")
        XCTAssertEqual(image.src, "images/team.jpg")
        XCTAssertEqual(image.alt, "The team at the offsite")
        XCTAssertEqual(image.objectFit, "cover")
        XCTAssertFalse(image.srcset)
        XCTAssertFalse(image.inPicture)
        XCTAssertNotNil(image.currentSrc)
    }

    func testImageFactsDecodeTolerantly() {
        XCTAssertNil(DesignPickedImage.decode(nil))
        XCTAssertNil(DesignPickedImage.decode(["src": "a.png"]), "no selector, no image")
        let bare = DesignPickedImage.decode(["selector": "img"])
        XCTAssertEqual(bare?.src, "")
        XCTAssertNil(bare?.alt, "an absent alt stays absent")
        XCTAssertEqual(bare?.objectFit, "fill")
        XCTAssertEqual(DesignPickedImage.decode(["selector": "img", "alt": ""])?.alt, "", "an empty alt is a decorative picture")
    }

    func testAPickWithoutImageFactsHasNone() throws {
        XCTAssertNil(try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "comment")).image)
    }

    // MARK: Kind

    func testAPickWithImageFactsIsTheImageKindWithItsOwnBarAndPanel() throws {
        let target = try target(of: try imagePick())
        let kind = DesignElementKind(target)
        XCTAssertEqual(kind, .image)
        XCTAssertEqual(kind.barGrips, [.imageReplace, .imageFit, .altText])
        XCTAssertEqual(
            kind.sections,
            [
                DesignEditGroup(section: .image, fields: [.imageReplace, .imageFit, .altText]),
                DesignEditGroup(section: .spacing, fields: [.padding, .margin]),
                DesignEditGroup(section: .corners, fields: [.radius]),
                DesignEditGroup(section: .more, fields: [.gap, .layout]),
            ]
        )
        XCTAssertFalse(kind.sections.contains { $0.section == .text }, "no Text section for a picture")
        let content = DesignSelectionBarContent.of(picked: target, collectedCount: 0, isTyping: false)
        XCTAssertEqual(content, .element(grips: kind.barGrips, hint: nil))
    }

    func testOtherKindsAreUnchanged() throws {
        let text = DesignEditTarget(anchor: try XCTUnwrap(try imagePick().anchor), text: "Hi", style: [:])
        XCTAssertEqual(DesignElementKind(text), .text)
        XCTAssertEqual(DesignElementKind(text).barGrips, [.size, .weight, .color, .alignment])
        let box = DesignEditTarget(anchor: text.anchor, text: nil, style: [:])
        XCTAssertEqual(DesignElementKind(box), .box)
    }

    // MARK: Fit and edits

    func testFitIsCoverOrContainAndTheOthersAreNeither() {
        XCTAssertEqual(DesignImageFit.fill.rawValue, "cover")
        XCTAssertEqual(DesignImageFit.fit.rawValue, "contain")
        XCTAssertEqual(DesignImageFit.current("cover"), .fill)
        XCTAssertEqual(DesignImageFit.current(" contain "), .fit)
        XCTAssertNil(DesignImageFit.current("fill"))
        XCTAssertNil(DesignImageFit.current("scale-down"))
    }

    func testTheEditsCarryTheImagesOwnSelector() {
        XCTAssertTrue(NSDictionary(dictionary: DesignEditRequest.image(selector: "#hero > img", attachmentId: "att-1").wireValue)
            .isEqual(to: ["kind": "image", "selector": "#hero > img", "attachmentId": "att-1"]))
        XCTAssertTrue(NSDictionary(dictionary: DesignEditRequest.attribute(selector: "img", name: "alt", value: "A team").wireValue)
            .isEqual(to: ["kind": "attribute", "selector": "img", "name": "alt", "value": "A team"]))
    }

    func testAPicturesFitIsWrittenToItsImgNotToThePicture() throws {
        let anchor = DesignPinAnchor(selector: "#hero", label: "Image", rect: DesignPreviewRect(x: 0, y: 0, width: 1, height: 1), viewportWidth: 1, viewportHeight: 1)
        let image = DesignPickedImage(selector: "#hero > picture > img", src: "a.png", inPicture: true)
        let target = DesignEditTarget(anchor: anchor, text: nil, style: [:], image: image)
        XCTAssertEqual(
            target.styleEdits(["object-fit": "cover", "padding": "8px"]),
            [
                .style(selector: "#hero", props: ["padding": "8px"]),
                .style(selector: "#hero > picture > img", props: ["object-fit": "cover"]),
            ]
        )
    }

    func testAFitChangeIsAStyleDraftOfTheOpenSession() async throws {
        let client = DesignClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.setPage(sessionId: "s1", ref: "a.html")
        edits.begin(try target(of: try imagePick()))

        edits.images.setFit(.fit)
        await edits.flush()

        let writes = client.edited.filter { !$0.preview }.map(\.edit)
        XCTAssertEqual(writes, [.style(selector: "#hero > img", props: ["object-fit": "contain"])])
        XCTAssertEqual(edits.images.fit(of: try XCTUnwrap(try imagePick().image)), .fit)
    }

    func testReplaceAttachesTheFileThenWritesTheImageEditAndRefusalsShowTheRuntimesWords() async throws {
        let client = DesignClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.setPage(sessionId: "s1", ref: "a.html")
        edits.begin(try target(of: try imagePick()))
        let file = URL(fileURLWithPath: "/tmp/new.png")

        await edits.images.replace(with: file)

        XCTAssertEqual(client.attachedImages.map(\.path), ["/tmp/new.png"])
        XCTAssertEqual(client.attachedImages.map(\.sessionId), ["s1"])
        XCTAssertEqual(client.edited.map(\.edit), [.image(selector: "#hero > img", attachmentId: "att-1")])
        XCTAssertNil(edits.error)

        client.attachOutcome = .rejected(code: "edit_image_refused", reason: "That file is not a web image.")
        await edits.images.replace(with: file)
        XCTAssertEqual(edits.error, "That file is not a web image.")
        XCTAssertEqual(client.edited.count, 1, "nothing is written for a refused file")
    }

    func testAltTextIsAnAttributeEditWithoutPreviewAndShowsAsWritten() async throws {
        let client = DesignClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.setPage(sessionId: "s1", ref: "a.html")
        edits.begin(try target(of: try imagePick()))
        let image = try XCTUnwrap(try imagePick().image)

        await edits.images.setAlt("  Our team at the lake  ")

        XCTAssertEqual(client.edited.map(\.edit), [.attribute(selector: "#hero > img", name: "alt", value: "Our team at the lake")])
        XCTAssertEqual(client.edited.map(\.preview), [false])
        XCTAssertEqual(edits.images.alt(of: image), "Our team at the lake")

        await edits.images.setAlt("Our team at the lake")
        XCTAssertEqual(client.edited.count, 1, "an unchanged description writes nothing")

        await edits.images.setAlt("")
        XCTAssertEqual(client.edited.last?.edit, .attribute(selector: "#hero > img", name: "alt", value: ""), "empty marks it decorative")
    }
}
