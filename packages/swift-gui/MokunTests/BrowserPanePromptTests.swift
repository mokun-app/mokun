import UniformTypeIdentifiers
import XCTest
@testable import Mokun

@MainActor
final class BrowserPanePromptTests: XCTestCase {
    func testStateDecodesEachPromptKind() throws {
        let json = """
        {"url":"https://shop.test/","title":"Shop","loading":false,"canGoBack":false,"canGoForward":false,
         "viewport":{"width":800,"height":600},
         "prompt":{"id":"prompt-4","kind":"select","site":"shop.test","selected":0,
           "options":[{"label":"Germany","disabled":false},{"label":"Mars","disabled":true,"group":"More"}],
           "anchor":{"x":20,"y":40,"width":120,"height":22}}}
        """
        let state = try JSONDecoder().decode(BrowserPaneState.self, from: Data(json.utf8))
        XCTAssertEqual(state.prompt?.kind, "select")
        XCTAssertEqual(state.prompt?.options?.last, BrowserPaneSelectOption(label: "Mars", disabled: true, group: "More"))
        XCTAssertEqual(state.prompt?.anchor?.width, 120)

        let dialog = try JSONDecoder().decode(BrowserPanePrompt.self, from: Data("""
        {"id":"prompt-5","kind":"dialog","site":"shop.test","dialog":"prompt","message":"Name?","defaultValue":"Ada"}
        """.utf8))
        XCTAssertEqual(dialog.defaultValue, "Ada")
    }

    func testStateDecodesACertificateWarning() throws {
        let json = """
        {"url":"about:blank","title":"","loading":false,"canGoBack":false,"canGoForward":false,
         "viewport":{"width":800,"height":600},
         "certificate":{"url":"https://192.168.1.1/","host":"192.168.1.1","kind":"untrusted",
           "code":"ERR_CERT_AUTHORITY_INVALID","canProceed":true}}
        """
        let state = try JSONDecoder().decode(BrowserPaneState.self, from: Data(json.utf8))
        XCTAssertEqual(
            state.certificate,
            BrowserPaneCertificate(
                host: "192.168.1.1", kind: "untrusted", code: "ERR_CERT_AUTHORITY_INVALID", canProceed: true)
        )
        let plain = try JSONDecoder().decode(BrowserPaneState.self, from: Data("""
        {"url":"https://a.test/","title":"","loading":false,"canGoBack":false,"canGoForward":false,
         "viewport":{"width":800,"height":600}}
        """.utf8))
        XCTAssertNil(plain.certificate)
    }

    func testAnsweredPromptHidesBeforeTheWireCatchesUp() {
        let store = BrowserPaneStore()
        let prompt = BrowserPanePrompt(id: "prompt-1", kind: "passkey", site: "login.test", operation: "sign_in")
        XCTAssertEqual(store.visiblePrompt(prompt)?.id, "prompt-1")
        store.answerPrompt(prompt, accept: false, sessionId: "s1")
        XCTAssertNil(store.visiblePrompt(prompt))
        XCTAssertNil(store.visiblePrompt(nil))
    }

    func testDropdownAnchorMapsIntoTheDrawnFrame() {
        // An 800×600 page drawn at half size, centred in a 600-wide area.
        let imageRect = BrowserPaneGeometry.imageRect(
            container: CGSize(width: 600, height: 300), imageSize: CGSize(width: 800, height: 600))
        let rect = BrowserPaneGeometry.localRect(
            viewportRect: CGRect(x: 20, y: 40, width: 120, height: 22),
            imageRect: imageRect,
            viewport: CGSize(width: 800, height: 600)
        )
        XCTAssertEqual(imageRect, CGRect(x: 100, y: 0, width: 400, height: 300))
        XCTAssertEqual(rect, CGRect(x: 110, y: 20, width: 60, height: 11))
    }

    func testFileChooserAcceptListBecomesContentTypes() {
        XCTAssertEqual(BrowserPanePromptOverlay.contentTypes(accept: ".pdf, image/*"), [.pdf, .image])
        XCTAssertEqual(BrowserPanePromptOverlay.contentTypes(accept: "application/pdf"), [.pdf])
        XCTAssertEqual(BrowserPanePromptOverlay.contentTypes(accept: nil), [])
        // An entry the system does not know widens the panel to any file.
        XCTAssertEqual(BrowserPanePromptOverlay.contentTypes(accept: ".pdf, x-weird/thing"), [])
    }
}
