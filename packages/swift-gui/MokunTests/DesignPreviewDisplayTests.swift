import CoreGraphics
import XCTest
@testable import Mokun

/// Device views and zoom of the native Design preview — client presentation
/// shared with Tauri through `contracts/design-preview-devices.json`.
final class DesignPreviewDisplayTests: XCTestCase {
    private let slot = CGSize(width: 800, height: 600)

    func testDevicesAndZoomMatchTheSharedContract() throws {
        // MokunTests/… → packages/swift-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/design-preview-devices.json")
        let contract = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
        let devices = try XCTUnwrap(contract["devices"] as? [[String: Any]])
        XCTAssertEqual(devices.compactMap { $0["id"] as? String }, DesignPreviewDevice.all.map(\.id))
        for (wire, device) in zip(devices, DesignPreviewDevice.all) {
            XCTAssertEqual((wire["width"] as? NSNumber)?.doubleValue, device.size.map { Double($0.width) }, device.id)
            XCTAssertEqual((wire["height"] as? NSNumber)?.doubleValue, device.size.map { Double($0.height) }, device.id)
            XCTAssertEqual(wire["mobile"] as? Bool, device.mobile, device.id)
        }
        let zoom = try XCTUnwrap(contract["zoom"] as? [String: Any])
        XCTAssertEqual(zoom["min"] as? Double, DesignCanvasZoom.range.lowerBound)
        XCTAssertEqual((zoom["max"] as? NSNumber)?.doubleValue, DesignCanvasZoom.range.upperBound)
        XCTAssertEqual(zoom["steps"] as? [Double], DesignCanvasZoom.steps)
        let deck = try XCTUnwrap(contract["deck"] as? [String: Any])
        XCTAssertEqual((deck["width"] as? NSNumber)?.doubleValue, Double(DesignPreviewDisplay.deckStage.width))
        XCTAssertEqual((deck["height"] as? NSNumber)?.doubleValue, Double(DesignPreviewDisplay.deckStage.height))
        XCTAssertEqual(contract["mobileUserAgent"] as? String, DesignPreviewDevice.mobileUserAgent)
    }

    func testFitLaysThePageOutAtTheSlot() {
        let fit = DesignPreviewDisplay.resolve(slot: slot, device: .fit, zoom: .fit)
        XCTAssertEqual(fit.viewport, slot)
        XCTAssertEqual(fit.scale, 1)
        XCTAssertEqual(fit.frameSize, slot)
        XCTAssertFalse(fit.mobile)
        XCTAssertEqual(DesignPreviewDisplay.resolve(slot: slot, device: .fit, zoom: .scale(1)), fit)
    }

    func testAZoomWithoutADeviceNarrowsTheLayoutLikePageZoom() {
        let doubled = DesignPreviewDisplay.resolve(slot: slot, device: .fit, zoom: .scale(2))
        XCTAssertEqual(doubled.viewport, CGSize(width: 400, height: 300))
        XCTAssertEqual(doubled.scale, 2)
        XCTAssertEqual(doubled.frameSize, slot, "the page still fills the slot")
        let tiny = DesignPreviewDisplay.resolve(slot: CGSize(width: 200, height: 100), device: .fit, zoom: .scale(3))
        XCTAssertEqual(tiny.viewport.width, DesignPreviewDisplay.minimumViewport)
    }

    func testADeviceKeepsItsLayoutAndIsDrawnToFitOrAtTheZoom() {
        let phone = DesignPreviewDisplay.resolve(slot: slot, device: .phone, zoom: .fit)
        XCTAssertEqual(phone.viewport, CGSize(width: 390, height: 844))
        XCTAssertEqual(phone.scale, 0.711, accuracy: 0.0005, "scaled to fit the slot's height")
        XCTAssertTrue(phone.mobile)
        XCTAssertLessThanOrEqual(phone.frameSize.height, slot.height + 0.5)
        let desktop = DesignPreviewDisplay.resolve(slot: slot, device: .desktop, zoom: .scale(1.5))
        XCTAssertEqual(desktop.viewport, CGSize(width: 1280, height: 800))
        XCTAssertEqual(desktop.frameSize, CGSize(width: 1920, height: 1200), "larger than the slot: it scrolls")
        XCTAssertFalse(desktop.mobile)
    }

    func testADeckPageShowsTheScaleItsStageIsDrawnAtAndFollowsTheSlot() {
        let wide = DesignPreviewDisplay.resolve(slot: CGSize(width: 960, height: 700), device: .fit, zoom: .fit)
        XCTAssertEqual(wide.shownScale(deck: true), 0.5, accuracy: 0.0005, "960 of 1920 px wide")
        XCTAssertEqual(wide.shownScale(deck: false), 1, "any other page is drawn at the page zoom")
        let narrow = DesignPreviewDisplay.resolve(slot: CGSize(width: 480, height: 700), device: .fit, zoom: .fit)
        XCTAssertEqual(narrow.shownScale(deck: true), 0.25, accuracy: 0.0005, "the title follows the slot")
        let short = DesignPreviewDisplay.resolve(slot: CGSize(width: 1920, height: 540), device: .fit, zoom: .fit)
        XCTAssertEqual(short.shownScale(deck: true), 0.5, accuracy: 0.0005, "the slot's height limits the stage")
        let zoomed = DesignPreviewDisplay.resolve(slot: CGSize(width: 960, height: 540), device: .fit, zoom: .scale(2))
        XCTAssertEqual(zoomed.shownScale(deck: true), 0.5, accuracy: 0.0005, "a page zoom narrows the layout; the stage refits")
        let phone = DesignPreviewDisplay.resolve(slot: slot, device: .phone, zoom: .fit)
        XCTAssertEqual(phone.shownScale(deck: true), phone.scale * 390 / 1920, accuracy: 0.0005)
    }

    func testTheBarNamesTheDeviceAndTheDrawnScale() {
        XCTAssertEqual(DesignPreviewDevice.title(device: "fit", zoom: 0.5), "Fit · \(DesignCanvasZoom.percent(0.5))")
        XCTAssertEqual(DesignCanvasZoom.percent(0.64, locale: Locale(identifier: "en_US")), "64%")
        XCTAssertEqual(DesignCanvasZoom.scale(0.64).label, DesignCanvasZoom.percent(0.64), "the title and the menu read a scale alike")
        XCTAssertEqual(DesignPreviewDevice.title(device: "phone", zoom: nil), "Phone")
        XCTAssertEqual(DesignPreviewDevice.title(device: "later", zoom: 1), "Fit · \(DesignCanvasZoom.percent(1))", "an unknown device reads as fit")
        XCTAssertEqual(DesignPreviewDevice.all.map(\.id), ["fit", "phone", "tablet", "desktop"])
    }

    func testCanvasZoomStepsAndKeys() {
        XCTAssertEqual(DesignCanvasZoom.clamped(9), .scale(3), "clamped to the range")
        XCTAssertEqual(DesignCanvasZoom.clamped(0.1), .scale(0.25))
        XCTAssertEqual(DesignCanvasZoom.scale(0.75).label, DesignCanvasZoom.percent(0.75))
        XCTAssertEqual(DesignCanvasZoom.fit.stepped(up: true, effective: 0.62), .scale(0.75), "fit steps from the drawn scale")
        XCTAssertEqual(DesignCanvasZoom.fit.stepped(up: false, effective: 0.62), .scale(0.5))
        XCTAssertEqual(DesignCanvasZoom.scale(2).stepped(up: true, effective: nil), .scale(2), "stays at the top step")
        XCTAssertEqual(DesignCanvasZoom.scale(1).stepped(up: false, effective: nil), .scale(0.75))
        XCTAssertEqual(DesignCanvasZoom.scale(1).forAgentKey("in", effective: nil), .scale(1.5))
        XCTAssertEqual(DesignCanvasZoom.scale(1).forAgentKey("out", effective: nil), .scale(0.75))
        XCTAssertEqual(DesignCanvasZoom.scale(1).forAgentKey("reset", effective: nil), .fit, "⌘0 fits, as before")
        XCTAssertEqual(DesignCanvasZoom.scale(1).forAgentKey("fit", effective: nil), .fit)
        XCTAssertNil(DesignCanvasZoom.scale(1).forAgentKey("wide", effective: nil))
    }

    @MainActor
    func testAgentZoomKeysAndATouchDeviceSwitchReachTheHost() {
        let host = DesignPreviewHost()
        host.slotSize = slot
        host.receive(.zoomKey("in"))
        XCTAssertEqual(host.zoom, .scale(1.5))
        XCTAssertEqual(host.shownZoom, 1.5)
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a.html", version: nil, modifiedAt: 1, runtimeInstance: nil))
        let loads = host.loadRevision
        host.setDevice("desktop")
        XCTAssertEqual(host.loadRevision, loads, "same user agent: no reload")
        host.setDevice("phone")
        XCTAssertEqual(host.loadRevision, loads + 1, "the page reads its user agent once: reload")
        host.reset()
        XCTAssertEqual(host.device, .fit)
        XCTAssertEqual(host.zoom, .fit)
    }

    @MainActor
    func testTheBarsScaleTracksTheSlotOfADeckPageWhileZoomKeysStepFromThePageZoom() {
        let host = DesignPreviewHost()
        host.slotSize = CGSize(width: 960, height: 700)
        XCTAssertEqual(host.shownZoom, 1, "a page without a stage")
        host.receive(.deck(index: 0, total: 5))
        XCTAssertEqual(host.shownZoom ?? 0, 0.5, accuracy: 0.0005)
        host.slotSize = CGSize(width: 480, height: 700)
        XCTAssertEqual(host.shownZoom ?? 0, 0.25, accuracy: 0.0005, "resizing the canvas updates it")
        host.receive(.zoomKey("in"))
        XCTAssertEqual(host.zoom, .scale(1.5), "fit steps from the page zoom (100 %), not the stage's scale")
        host.slotSize = .zero
        XCTAssertNil(host.shownZoom)
    }

    @MainActor
    func testDisplayInAMeasuredSlotIgnoresTheReportedSlot() {
        let host = DesignPreviewHost()
        host.slotSize = CGSize(width: 960, height: 700)
        host.setDevice("phone")
        let measured = CGSize(width: 200, height: 700)
        XCTAssertEqual(host.display(in: measured), .resolve(slot: measured, device: .phone, zoom: .fit))
        XCTAssertNotEqual(host.display(in: measured), host.display, "the reported slot lags a resize by a frame")
        XCTAssertEqual(host.display(in: host.slotSize), host.display)
    }
}
